import zlib from 'node:zlib';
import type { DetectedFormat, ToolResultItem } from '../types.js';
import { analyzeEncodedText, redactSensitiveText } from './encodedContent.js';
import { scanEmbeddedSignatures } from './stringsAndSignatures.js';

const MAX_TEXT_CHUNK_DECOMPRESS = 65_536; // 64 KiB decompression-bomb cap

// Standard IEEE 802.3 CRC-32 lookup table for PNG chunk verification
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface PngChunk {
  type: string;
  length: number;
  offset: number;
  data: Buffer;
  crcExpected: number;
  crcActual: number;
  crcValid: boolean;
}

function parsePngChunks(buf: Buffer): { chunks: PngChunk[]; eofOffset: number | null; error?: string } {
  if (buf.length < 8) return { chunks: [], eofOffset: null, error: 'Buffer shorter than PNG signature' };
  const chunks: PngChunk[] = [];
  let offset = 8;
  let eofOffset: number | null = null;

  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataEnd = offset + 8 + length;
    if (dataEnd + 4 > buf.length) {
      return { chunks, eofOffset, error: `Truncated chunk ${type} at offset ${offset}` };
    }
    const crcExpected = buf.readUInt32BE(dataEnd);
    const data = buf.subarray(offset + 4, dataEnd);
    const crcActual = crc32(data);
    chunks.push({
      type,
      length,
      offset,
      data: buf.subarray(offset + 8, dataEnd),
      crcExpected,
      crcActual,
      crcValid: crcExpected === crcActual,
    });
    offset = dataEnd + 4;
    if (type === 'IEND') {
      eofOffset = offset;
      break;
    }
  }

  return { chunks, eofOffset };
}

function extractPngTextPayload(type: string, data: Buffer): { keyword: string; text: string } | null {
  const nul = data.indexOf(0x00);
  if (nul <= 0) return null;
  const keyword = data.subarray(0, nul).toString('latin1');

  if (type === 'tEXt') {
    return { keyword, text: data.subarray(nul + 1).toString('latin1') };
  }
  if (type === 'zTXt' && nul + 2 <= data.length && data[nul + 1] === 0) {
    try {
      const inflated = zlib.inflateSync(data.subarray(nul + 2), {
        maxOutputLength: MAX_TEXT_CHUNK_DECOMPRESS,
      });
      return { keyword, text: inflated.toString('utf8') };
    } catch {
      return { keyword, text: '[compressed data exceeded limit or failed inflation]' };
    }
  }
  if (type === 'iTXt' && nul + 3 <= data.length) {
    const compressionFlag = data[nul + 1];
    // Skip compressionMethod (1 byte), languageTag (nul-terminated), translatedKeyword (nul-terminated)
    let pos = nul + 3;
    const langEnd = data.indexOf(0x00, pos);
    if (langEnd === -1) return null;
    pos = langEnd + 1;
    const transEnd = data.indexOf(0x00, pos);
    if (transEnd === -1) return null;
    const rest = data.subarray(transEnd + 1);
    if (compressionFlag === 1) {
      try {
        const inflated = zlib.inflateSync(rest, {
          maxOutputLength: MAX_TEXT_CHUNK_DECOMPRESS,
        });
        return { keyword, text: inflated.toString('utf8') };
      } catch {
        return { keyword, text: '[compressed iTXt data exceeded limit or failed inflation]' };
      }
    }
    return { keyword, text: rest.toString('utf8') };
  }
  return null;
}

export function analyzePngChunks(buf: Buffer): ToolResultItem {
  const start = Date.now();
  const { chunks, error } = parsePngChunks(buf);
  const findings: string[] = [];
  const counts = new Map<string, number>();

  let seenIhdr = false;
  let seenIdat = false;
  let seenPlte = false;
  let seenIend = false;

  for (let idx = 0; idx < chunks.length; idx++) {
    const ch = chunks[idx];
    const prevCount = counts.get(ch.type) ?? 0;
    counts.set(ch.type, prevCount + 1);

    if (idx === 0 && ch.type !== 'IHDR') {
      findings.push(`Malformed PNG chunk ordering: first chunk is ${ch.type} instead of IHDR (offset ${ch.offset})`);
    }
    if (ch.type === 'IHDR') {
      if (seenIhdr) findings.push(`Duplicate critical chunk IHDR at offset ${ch.offset}`);
      seenIhdr = true;
      if (ch.length === 13 && ch.data.length === 13) {
        const w = ch.data.readUInt32BE(0);
        const h = ch.data.readUInt32BE(4);
        const bitDepth = ch.data[8];
        const colorType = ch.data[9];
        findings.push(`IHDR: ${w}x${h}, bitDepth=${bitDepth}, colorType=${colorType} (offset ${ch.offset})`);
        if (colorType === 4 || colorType === 6) {
          findings.push(`Image includes an alpha channel (colorType=${colorType}) — inspect for alpha-channel steganography`);
        }
      } else {
        findings.push(`Invalid IHDR length ${ch.length} (expected 13) at offset ${ch.offset}`);
      }
    } else if (ch.type === 'PLTE') {
      if (seenPlte) findings.push(`Duplicate critical chunk PLTE at offset ${ch.offset}`);
      if (seenIdat) findings.push(`Malformed PNG chunk ordering: PLTE appears after IDAT at offset ${ch.offset}`);
      seenPlte = true;
      if (ch.length % 3 !== 0) {
        findings.push(`Malformed PLTE chunk length ${ch.length} (not divisible by 3) at offset ${ch.offset}`);
      }
    } else if (ch.type === 'IDAT') {
      seenIdat = true;
    } else if (ch.type === 'IEND') {
      if (seenIend) findings.push(`Duplicate critical chunk IEND at offset ${ch.offset}`);
      seenIend = true;
    } else if (ch.type === 'eXIf') {
      findings.push(`Embedded EXIF metadata chunk (eXIf, ${ch.length} bytes) at offset ${ch.offset}`);
    } else if (ch.type === 'tEXt' || ch.type === 'zTXt' || ch.type === 'iTXt') {
      const extracted = extractPngTextPayload(ch.type, ch.data);
      if (extracted) {
        const encoded = analyzeEncodedText(extracted.text);
        if (encoded) {
          findings.push(
            `PNG ${ch.type} "${extracted.keyword}" at offset ${ch.offset} contains ${encoded.encoding.toUpperCase()}-encoded content${encoded.secretType ? ` (${encoded.secretType})` : ''}: ${encoded.redactedPreview}`,
          );
        } else {
          const safe = redactSensitiveText(extracted.text);
          findings.push(
            `PNG ${ch.type} "${extracted.keyword}" at offset ${ch.offset}: "${safe.redacted}"`,
          );
        }
      } else {
        findings.push(`Ancillary text chunk ${ch.type} (${ch.length} bytes) at offset ${ch.offset}`);
      }
    } else if (!['gAMA', 'cHRM', 'sRGB', 'pHYs', 'tIME', 'bKGD', 'tRNS', 'sBIT', 'iCCP'].includes(ch.type)) {
      findings.push(`Unknown/non-standard ancillary chunk ${ch.type} (${ch.length} bytes) at offset ${ch.offset}`);
    }
  }
  if (!seenIend && !error) {
    findings.push('Missing critical IEND chunk');
  }

  // Bounded IDAT LSB distribution check (max 2 MiB inflated)
  const idatBuffers = chunks.filter((c) => c.type === 'IDAT').map((c) => c.data);
  if (idatBuffers.length > 0) {
    try {
      const inflated = zlib.inflateSync(Buffer.concat(idatBuffers), { maxOutputLength: 2 * 1024 * 1024 });
      if (inflated.length > 64) {
        let ones = 0;
        for (let i = 0; i < inflated.length; i++) {
          if ((inflated[i] & 1) === 1) ones += 1;
        }
        const ratio = ones / inflated.length;
        if (ratio >= 0.48 && ratio <= 0.52) {
          findings.push(
            `LSB bit-1 ratio in decompressed image data is ${(ratio * 100).toFixed(2)}% (near 50/50 uniform distribution — indicator only, not proof of LSB steganography)`,
          );
        }
      }
    } catch {
      // Ignore if IDAT exceeds 2 MiB cap or is malformed
    }
  }

  if (error) findings.push(error);

  const rawLines = chunks.map(
    (c) => `offset=${c.offset} type=${c.type} len=${c.length} crc=${c.crcValid ? 'OK' : 'MISMATCH'}`,
  );

  return {
    tool: 'native:png-chunks',
    category: 'metadata',
    status: 'completed',
    summary: `Parsed ${chunks.length} PNG chunk(s) (${[...counts.entries()].map(([k, v]) => `${k}:${v}`).join(', ')})`,
    findings,
    rawOutput: rawLines.join('\n'),
    durationMs: Date.now() - start,
  };
}

export function analyzePngCrc(buf: Buffer): ToolResultItem {
  const start = Date.now();
  const { chunks, error } = parsePngChunks(buf);
  const bad = chunks.filter((c) => !c.crcValid);
  const findings = bad.map(
    (c) => `CRC mismatch in chunk ${c.type} at offset ${c.offset}: expected 0x${c.crcExpected.toString(16)}, computed 0x${c.crcActual.toString(16)}`,
  );
  if (error) findings.push(error);

  return {
    tool: 'native:png-crc',
    category: 'integrity',
    status: 'completed',
    summary:
      bad.length === 0 && !error
        ? `All ${chunks.length} PNG chunk CRCs verified`
        : `${bad.length} PNG chunk CRC mismatch(es) detected`,
    findings,
    rawOutput: chunks
      .map((c) => `${c.type}@${c.offset}: stored=0x${c.crcExpected.toString(16)} actual=0x${c.crcActual.toString(16)}`)
      .join('\n'),
    durationMs: Date.now() - start,
  };
}

export function analyzeJpegMarkers(buf: Buffer): ToolResultItem {
  const start = Date.now();
  const markers: { marker: string; offset: number; length: number }[] = [];
  const findings: string[] = [];

  const soiOffset = buf.indexOf(Buffer.from([0xff, 0xd8]));
  if (soiOffset === -1) {
    return {
      tool: 'native:jpeg-markers',
      category: 'metadata',
      status: 'failed',
      summary: 'Missing JPEG SOI (FFD8) marker',
      findings: ['No JPEG Start-of-Image (FFD8) marker found'],
      rawOutput: null,
      durationMs: Date.now() - start,
    };
  }
  if (soiOffset > 0) {
    findings.push(`Detected ${soiOffset} byte(s) before JPEG SOI marker at offset ${soiOffset}`);
  }
  markers.push({ marker: 'SOI (FFD8)', offset: soiOffset, length: 2 });

  let offset = soiOffset + 2;
  let eoiFound = false;
  let dqtCount = 0;

  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const markerStart = offset;
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;

    const code = buf[offset];
    offset += 1;
    const hex = `FF${code.toString(16).toUpperCase().padStart(2, '0')}`;

    if (code === 0xd9) {
      markers.push({ marker: 'EOI (FFD9)', offset: markerStart, length: 2 });
      eoiFound = true;
      if (offset < buf.length) {
        findings.push(`Detected ${buf.length - offset} byte(s) after JPEG EOI marker at offset ${offset}`);
      }
      break;
    }
    if (code === 0x00 || (code >= 0xd0 && code <= 0xd7)) {
      continue;
    }
    if (offset + 1 >= buf.length) {
      findings.push(`Truncated JPEG marker ${hex} at offset ${markerStart}`);
      break;
    }

    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) {
      findings.push(`Malformed JPEG segment ${hex} length (${segLen}) at offset ${markerStart}`);
      break;
    }

    markers.push({ marker: hex, offset: markerStart, length: segLen });

    if (code >= 0xe0 && code <= 0xef) {
      const appNum = code - 0xe0;
      if (segLen > 32_768) {
        findings.push(`Unusually large APP${appNum} segment (${segLen} bytes) at offset ${markerStart}`);
      } else {
        findings.push(`APP${appNum} metadata segment (${hex}, ${segLen} bytes) at offset ${markerStart}`);
      }
    } else if (code === 0xdb) {
      dqtCount += 1;
    } else if (code === 0xc0 || code === 0xc2) {
      if (segLen >= 7) {
        const precision = buf[offset + 2];
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        const sofLabel = code === 0xc0 ? 'SOF0 (Baseline)' : 'SOF2 (Progressive)';
        findings.push(`${sofLabel}: ${width}x${height}, precision=${precision}-bit (offset ${markerStart})`);
      }
    } else if (code === 0xfe) {
      if (segLen > 4096) {
        findings.push(`Unusually large JPEG COM comment segment (${segLen} bytes) at offset ${markerStart}`);
      }
      const commentBytes = buf.subarray(offset + 2, Math.min(buf.length, offset + segLen));
      const rawComment = commentBytes.toString('utf8');
      const encoded = analyzeEncodedText(rawComment);
      if (encoded) {
        findings.push(
          `JPEG COM comment segment (${segLen} bytes, offset ${markerStart}) contains ${encoded.encoding.toUpperCase()}-encoded content${encoded.secretType ? ` [${encoded.secretType}]` : ''}: ${encoded.redactedPreview}`,
        );
      } else {
        const safe = redactSensitiveText(rawComment);
        findings.push(`JPEG COM comment segment (${segLen} bytes, offset ${markerStart}): "${safe.redacted}"`);
      }
    }

    if (code === 0xda) {
      // Start of Scan: skip entropy-coded scan data respecting FF 00 byte-stuffing and RSTn (FF D0..D7)
      let scan = offset + segLen;
      while (scan + 1 < buf.length) {
        if (buf[scan] === 0xff) {
          const next = buf[scan + 1];
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7) || next === 0xff) {
            scan += 2;
            continue;
          }
          if (next === 0xd9) {
            markers.push({ marker: 'EOI (FFD9)', offset: scan, length: 2 });
            eoiFound = true;
            if (scan + 2 < buf.length) {
              findings.push(`Detected ${buf.length - (scan + 2)} byte(s) after JPEG EOI marker at offset ${scan + 2}`);
            }
            offset = scan + 2;
            break;
          }
          // Another marker encountered after scan
          offset = scan;
          break;
        }
        scan += 1;
      }
      if (eoiFound || scan + 1 >= buf.length) break;
      continue;
    }

    offset += segLen;
  }

  if (dqtCount > 0) {
    findings.push(`Quantization tables (DQT): ${dqtCount} segment(s)`);
  }
  if (!eoiFound) {
    findings.push('Missing or malformed JPEG EOI (FFD9) marker');
  }

  return {
    tool: 'native:jpeg-markers',
    category: 'metadata',
    status: 'completed',
    summary: `Inspected ${markers.length} JPEG marker segment(s) (${eoiFound ? 'EOI valid' : 'EOI missing'})`,
    findings,
    rawOutput: markers.map((m) => `offset=${m.offset} marker=${m.marker} len=${m.length}`).join('\n'),
    durationMs: Date.now() - start,
  };
}

export function analyzeGifStructure(buf: Buffer): ToolResultItem {
  const start = Date.now();
  if (buf.length < 13) {
    return {
      tool: 'native:gif-structure',
      category: 'metadata',
      status: 'failed',
      summary: 'Truncated GIF header',
      findings: ['File shorter than 13-byte GIF header + logical screen descriptor'],
      rawOutput: null,
      durationMs: Date.now() - start,
    };
  }

  const version = buf.subarray(0, 6).toString('ascii');
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const packed = buf[10];
  const hasGct = (packed & 0x80) !== 0;
  const gctSize = hasGct ? 3 * 2 ** ((packed & 0x07) + 1) : 0;

  const findings: string[] = [`Header ${version}, canvas ${width}x${height}, GCT=${gctSize} bytes`];
  let offset = 13 + gctSize;
  let extCount = 0;
  let trailerFound = false;

  while (offset < buf.length) {
    const block = buf[offset];
    if (block === 0x3b) {
      trailerFound = true;
      break;
    }
    if (block === 0x21 && offset + 1 < buf.length) {
      const label = buf[offset + 1];
      const extOffset = offset;
      extCount += 1;
      offset += 2;
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      while (offset < buf.length) {
        const subLen = buf[offset];
        offset += 1;
        if (subLen === 0) break;
        const slice = buf.subarray(offset, Math.min(buf.length, offset + subLen));
        if (label === 0xfe && totalBytes < MAX_TEXT_CHUNK_DECOMPRESS) {
          chunks.push(slice);
          totalBytes += slice.length;
        }
        offset += subLen;
      }
      if (label === 0xfe) {
        const commentText = Buffer.concat(chunks).toString('utf8');
        const encoded = analyzeEncodedText(commentText);
        if (encoded) {
          findings.push(
            `GIF Comment Extension (0xFE) at offset ${extOffset} contains ${encoded.encoding.toUpperCase()}-encoded content${encoded.secretType ? ` [${encoded.secretType}]` : ''}: ${encoded.redactedPreview}`,
          );
        } else {
          const safe = redactSensitiveText(commentText);
          findings.push(`GIF Comment Extension (0xFE) at offset ${extOffset}: "${safe.redacted}"`);
        }
      }
      if (label === 0xff) findings.push(`GIF Application Extension (0xFF) at offset ${extOffset}`);
      continue;
    }
    if (block === 0x2c && offset + 9 < buf.length) {
      const lctPacked = buf[offset + 9];
      const lctSize = (lctPacked & 0x80) !== 0 ? 3 * 2 ** ((lctPacked & 0x07) + 1) : 0;
      offset += 10 + lctSize + 1; // +1 for LZW min code size
      while (offset < buf.length) {
        const subLen = buf[offset];
        offset += 1;
        if (subLen === 0) break;
        offset += subLen;
      }
      continue;
    }
    break;
  }

  return {
    tool: 'native:gif-structure',
    category: 'metadata',
    status: 'completed',
    summary: `${version} (${width}x${height}), ${extCount} extension block(s), trailer ${trailerFound ? 'present' : 'missing'}`,
    findings,
    rawOutput: `version=${version} width=${width} height=${height} gctBytes=${gctSize} extensions=${extCount} trailerFound=${trailerFound}`,
    durationMs: Date.now() - start,
  };
}

export function findCanonicalEofOffset(buf: Buffer, format: DetectedFormat): number | null {
  if (format === 'png') {
    return parsePngChunks(buf).eofOffset;
  }
  if (format === 'jpeg') {
    for (let i = buf.length - 2; i >= 2; i--) {
      if (buf[i] === 0xff && buf[i + 1] === 0xd9) {
        return i + 2;
      }
    }
    return null;
  }
  if (format === 'gif') {
    const idx = buf.lastIndexOf(0x3b);
    return idx !== -1 ? idx + 1 : null;
  }
  if (format === 'bmp' && buf.length >= 6) {
    const declaredSize = buf.readUInt32LE(2);
    return declaredSize > 0 && declaredSize <= buf.length ? declaredSize : null;
  }
  if (format === 'webp' && buf.length >= 8) {
    const riffSize = buf.readUInt32LE(4) + 8;
    return riffSize <= buf.length ? riffSize : null;
  }
  return null;
}

export function analyzeEofTrailingData(buf: Buffer, format: DetectedFormat): ToolResultItem {
  const start = Date.now();
  const eofOffset = findCanonicalEofOffset(buf, format);

  if (eofOffset === null) {
    return {
      tool: 'native:eof-trailing-data',
      category: 'hidden_data',
      status: 'completed',
      summary: 'Could not determine canonical EOF marker for this format',
      findings: [],
      rawOutput: `fileSize=${buf.length}, format=${format}`,
      durationMs: Date.now() - start,
    };
  }

  const trailingBytes = Math.max(0, buf.length - eofOffset);
  const findings: string[] = [];

  if (trailingBytes > 0) {
    findings.push(
      `Format ${format.toUpperCase()} canonical EOF at offset ${eofOffset}; detected ${trailingBytes} trailing byte(s) starting at offset ${eofOffset}`,
    );
    const trailingSlice = buf.subarray(eofOffset);
    const embeddedInTrailing = scanEmbeddedSignatures(trailingSlice, {
      startOffset: 0,
      eofOffset: 0,
    });
    for (const m of embeddedInTrailing.slice(0, 10)) {
      findings.push(
        `Trailing data contains ${m.fileType} (${m.signature}) at file offset ${eofOffset + m.offset} (verified=${m.verified})`,
      );
    }

    const trailingText = trailingSlice.subarray(0, 65_536).toString('utf8');
    const encoded = analyzeEncodedText(trailingText);
    if (encoded) {
      findings.push(
        `Trailing data contains ${encoded.encoding.toUpperCase()}-encoded text${encoded.secretType ? ` [${encoded.secretType}]` : ''}: ${encoded.redactedPreview}`,
      );
    }
  }

  return {
    tool: 'native:eof-trailing-data',
    category: 'hidden_data',
    status: 'completed',
    summary:
      trailingBytes > 0
        ? `${trailingBytes} byte(s) appended after ${format.toUpperCase()} EOF`
        : 'No trailing data after EOF marker',
    findings,
    rawOutput:
      trailingBytes > 0
        ? `format=${format}, eofOffset=${eofOffset}, trailingStart=${eofOffset}, totalSize=${buf.length}, trailingBytes=${trailingBytes}\nPreview (hex): ${buf.subarray(eofOffset, eofOffset + 64).toString('hex')}`
        : `format=${format}, eofOffset=${eofOffset}, totalSize=${buf.length}, trailingBytes=0`,
    durationMs: Date.now() - start,
  };
}
