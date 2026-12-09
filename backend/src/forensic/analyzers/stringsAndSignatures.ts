import type { ToolResultItem } from '../types.js';
import { analyzeEncodedText, redactSensitiveText } from './encodedContent.js';

const MAX_SCAN_BYTES = 4 * 1024 * 1024;
const MAX_EXTRACTED_STRINGS = 500;
const MAX_FINDINGS = 30;

function extractAsciiStrings(buf: Buffer, minLength: number): string[] {
  const out: string[] = [];
  let current = '';
  const limit = Math.min(buf.length, MAX_SCAN_BYTES);

  for (let i = 0; i < limit; i++) {
    const b = buf[i];
    if ((b >= 0x20 && b <= 0x7e) || b === 0x09) {
      current += String.fromCharCode(b);
    } else {
      if (current.length >= minLength) {
        out.push(current);
        if (out.length >= MAX_EXTRACTED_STRINGS) return out;
      }
      current = '';
    }
  }
  if (current.length >= minLength && out.length < MAX_EXTRACTED_STRINGS) {
    out.push(current);
  }
  return out;
}

function extractUtf16Strings(buf: Buffer, minLength: number, littleEndian: boolean): string[] {
  const out: string[] = [];
  let current = '';
  const limit = Math.min(buf.length, MAX_SCAN_BYTES);

  for (let i = 0; i + 1 < limit; i += 2) {
    const lo = littleEndian ? buf[i] : buf[i + 1];
    const hi = littleEndian ? buf[i + 1] : buf[i];
    if (hi === 0x00 && ((lo >= 0x20 && lo <= 0x7e) || lo === 0x09)) {
      current += String.fromCharCode(lo);
    } else {
      if (current.length >= minLength) {
        out.push(current);
        if (out.length >= 100) return out;
      }
      current = '';
    }
  }
  if (current.length >= minLength && out.length < 100) {
    out.push(current);
  }
  return out;
}

function classifyString(s: string): string | null {
  if (/-----BEGIN [A-Z0-9 ]+-----/.test(s)) return 'PEM marker';
  if (/(?:password|passwd|secret|api_key|apikey|private_key|access_token)\s*[:=]/i.test(s)) {
    return 'Password/secret keyword';
  }
  if (/\b(?:powershell|cmd\.exe|\/bin\/sh|\/bin\/bash|curl\s+|wget\s+|nc\s+-e)\b/i.test(s)) {
    return 'Command indicator';
  }
  if (/https?:\/\/[^\s"'<>]+/i.test(s)) return 'URL';
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(s)) return 'Email address';
  if (/(?:[A-Za-z]:\\|\/(?:etc|usr|var|home|tmp)\/)[A-Za-z0-9._\\/-]+/.test(s)) return 'File path';
  if (/\b(?:flag|ctf)\{[^}]+\}/i.test(s)) return 'CTF/marker string';
  return null;
}

export function analyzePrintableStrings(buf: Buffer, minLength = 6): ToolResultItem {
  const start = Date.now();
  const ascii = extractAsciiStrings(buf, minLength);
  const utf16le = extractUtf16Strings(buf, minLength, true);
  const utf16be = extractUtf16Strings(buf, minLength, false);

  const all = [
    ...ascii.map((text) => ({ encoding: 'ASCII', text })),
    ...utf16le.map((text) => ({ encoding: 'UTF-16LE', text })),
    ...utf16be.map((text) => ({ encoding: 'UTF-16BE', text })),
  ];

  const findings: string[] = [];
  const rawPreview: string[] = [];

  for (const item of all) {
    const safe = redactSensitiveText(item.text);
    if (rawPreview.length < 100) {
      rawPreview.push(`[${item.encoding}] ${safe.redacted}`);
    }

    if (findings.length >= MAX_FINDINGS) continue;

    const category = classifyString(item.text);
    if (category) {
      findings.push(`${category} (${item.encoding}): "${safe.redacted}"`);
      continue;
    }

    if (item.text.length >= 24) {
      const encoded = analyzeEncodedText(item.text);
      if (encoded) {
        findings.push(
          `Encoded ${encoded.encoding.toUpperCase()} string (${item.encoding})${encoded.secretType ? ` [${encoded.secretType}]` : ''}: ${encoded.redactedPreview}`,
        );
      }
    }
  }

  return {
    tool: 'native:printable-strings',
    category: 'metadata',
    status: 'completed',
    summary: `Extracted ${ascii.length} ASCII, ${utf16le.length} UTF-16LE, ${utf16be.length} UTF-16BE string(s)`,
    findings,
    rawOutput: rawPreview.join('\n').slice(0, 32_768),
    durationMs: Date.now() - start,
  };
}

interface EmbeddedSignature {
  fileType: string;
  signatureName: string;
  bytes: number[];
  headerOffsetAdjust?: number;
  verify?: (buf: Buffer, offset: number) => boolean;
}

const EMBEDDED_SIGNATURES: EmbeddedSignature[] = [
  {
    fileType: 'ZIP',
    signatureName: 'PK\\x03\\x04',
    bytes: [0x50, 0x4b, 0x03, 0x04],
    verify: (buf, offset) => buf.indexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]), offset + 4) !== -1,
  },
  {
    fileType: 'PDF',
    signatureName: '%PDF-',
    bytes: [0x25, 0x50, 0x44, 0x46, 0x2d],
    verify: (buf, offset) => buf.indexOf(Buffer.from('%%EOF', 'ascii'), offset + 5) !== -1,
  },
  {
    fileType: 'PNG',
    signatureName: '89 50 4E 47 0D 0A 1A 0A',
    bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    verify: (buf, offset) => buf.subarray(offset + 12, offset + 16).toString('ascii') === 'IHDR',
  },
  {
    fileType: 'JPEG',
    signatureName: 'FF D8 FF',
    bytes: [0xff, 0xd8, 0xff],
    verify: (buf, offset) => {
      const m = buf[offset + 3];
      return m !== undefined && ((m >= 0xe0 && m <= 0xef) || m === 0xdb || m === 0xc0);
    },
  },
  {
    fileType: 'GIF',
    signatureName: 'GIF89a',
    bytes: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
    verify: (buf, offset) => offset + 13 <= buf.length,
  },
  {
    fileType: 'GIF',
    signatureName: 'GIF87a',
    bytes: [0x47, 0x49, 0x46, 0x38, 0x37, 0x61],
    verify: (buf, offset) => offset + 13 <= buf.length,
  },
  {
    fileType: 'GZIP',
    signatureName: '1F 8B 08',
    bytes: [0x1f, 0x8b, 0x08],
  },
  {
    fileType: 'RAR',
    signatureName: 'Rar!',
    bytes: [0x52, 0x61, 0x72, 0x21],
  },
  {
    fileType: '7z',
    signatureName: '37 7A BC AF 27 1C',
    bytes: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c],
  },
  {
    fileType: 'ELF',
    signatureName: '7F 45 4C 46',
    bytes: [0x7f, 0x45, 0x4c, 0x46],
    verify: (buf, offset) => offset + 16 <= buf.length && (buf[offset + 4] === 1 || buf[offset + 4] === 2),
  },
  {
    fileType: 'PE',
    signatureName: 'MZ (PE)',
    bytes: [0x4d, 0x5a],
    verify: (buf, offset) => {
      if (offset + 0x40 > buf.length) return false;
      const peOffset = buf.readUInt32LE(offset + 0x3c);
      if (peOffset < 0x40 || offset + peOffset + 4 > buf.length) return false;
      return buf.subarray(offset + peOffset, offset + peOffset + 4).toString('ascii') === 'PE\0\0';
    },
  },
  {
    fileType: 'TAR',
    signatureName: 'ustar',
    bytes: [0x75, 0x73, 0x74, 0x61, 0x72],
    headerOffsetAdjust: -257,
    verify: (_buf, headerOffset) => headerOffset >= 0,
  },
];

export interface EmbeddedMatch {
  fileType: string;
  signature: string;
  offset: number;
  verified: boolean;
  confidence: 'high' | 'medium' | 'low';
  region: 'trailing_after_eof' | 'inside_container';
}

export function scanEmbeddedSignatures(
  buf: Buffer,
  options: { startOffset?: number; eofOffset?: number | null } = {},
): EmbeddedMatch[] {
  const startOffset = options.startOffset ?? 1;
  const eofOffset = options.eofOffset ?? null;
  const matches: EmbeddedMatch[] = [];

  for (const sig of EMBEDDED_SIGNATURES) {
    const needle = Buffer.from(sig.bytes);
    let idx = buf.indexOf(needle, startOffset);
    while (idx !== -1) {
      const actualOffset = idx + (sig.headerOffsetAdjust ?? 0);
      if (actualOffset >= startOffset) {
        const verified = sig.verify ? sig.verify(buf, actualOffset) : false;
        const inTrailing = eofOffset !== null && actualOffset >= eofOffset;

        // Avoid noisy unverified 2-3 byte collisions inside compressed container data
        const isShortSig = sig.bytes.length <= 3;
        if (!isShortSig || verified || inTrailing) {
          const confidence: EmbeddedMatch['confidence'] =
            verified && inTrailing
              ? 'high'
              : verified || inTrailing
                ? 'medium'
                : 'low';

          matches.push({
            fileType: sig.fileType,
            signature: sig.signatureName,
            offset: actualOffset,
            verified,
            confidence,
            region: inTrailing ? 'trailing_after_eof' : 'inside_container',
          });
        }
      }
      if (matches.length >= 50) break;
      idx = buf.indexOf(needle, idx + needle.length);
    }
    if (matches.length >= 50) break;
  }

  matches.sort((a, b) => a.offset - b.offset);
  return matches;
}

export function analyzeEmbeddedSignatures(
  buf: Buffer,
  options: { eofOffset?: number | null } = {},
): ToolResultItem {
  const start = Date.now();
  const matches = scanEmbeddedSignatures(buf, { startOffset: 1, eofOffset: options.eofOffset });

  const findings = matches.map(
    (m) =>
      `Embedded ${m.fileType} (${m.signature}) at offset ${m.offset} — confidence=${m.confidence}, region=${m.region}, structureVerified=${m.verified}`,
  );

  return {
    tool: 'native:embedded-signatures',
    category: 'embedded_files',
    status: 'completed',
    summary:
      matches.length > 0
        ? `Detected ${matches.length} embedded signature match(es)`
        : 'No embedded file signatures detected',
    findings,
    rawOutput: matches
      .map(
        (m) =>
          `offset=${m.offset} type=${m.fileType} sig=${m.signature} confidence=${m.confidence} verified=${m.verified} region=${m.region}`,
      )
      .join('\n'),
    durationMs: Date.now() - start,
  };
}
