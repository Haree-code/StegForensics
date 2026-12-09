import { describe, it, expect } from 'vitest';
import zlib from 'node:zlib';
import { analyzeEncodedText } from '../src/forensic/analyzers/encodedContent.js';
import {
  analyzeGifStructure,
  analyzeJpegMarkers,
  analyzePngChunks,
} from '../src/forensic/analyzers/imageStructure.js';
import { parseExiftoolJson } from '../src/forensic/tools/externalTools.js';

function makePngChunk(type: string, data: Buffer): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let c = 0xffffffff;
  for (let i = 0; i < typeAndData.length; i++) c = crcTable[(c ^ typeAndData[i]) & 0xff] ^ (c >>> 8);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([len, typeAndData, crc]);
}

describe('F2 Metadata & Encoded-Content Analysis', () => {
  it('detects, decodes, and redacts hex-encoded synthetic PEM in JPEG COM segment', () => {
    const syntheticPem =
      '-----BEGIN PRIVATE KEY-----\nSYNTHETIC_TEST_KEY_BODY_DO_NOT_USE_1234567890\n-----END PRIVATE KEY-----';
    const hexPayload = Buffer.from(syntheticPem, 'utf8').toString('hex');
    const comBytes = Buffer.from(hexPayload, 'ascii');
    const len = Buffer.alloc(2);
    len.writeUInt16BE(comBytes.length + 2, 0);

    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      Buffer.from([0xff, 0xfe]),
      len,
      comBytes,
      Buffer.from([0xff, 0xd9]),
    ]);

    const result = analyzeJpegMarkers(jpeg);
    expect(result.status).toBe('completed');
    expect(result.findings.some((f) => f.includes('HEX-encoded'))).toBe(true);
    expect(result.findings.some((f) => f.includes('PEM Private Key (PRIVATE KEY)'))).toBe(true);
    expect(result.findings.some((f) => f.includes('REDACTED SECRET MATERIAL'))).toBe(true);
    // Secret body must NEVER appear unredacted in findings or rawOutput
    expect(result.findings.join('\n')).not.toContain('SYNTHETIC_TEST_KEY_BODY_DO_NOT_USE');
    expect(result.rawOutput ?? '').not.toContain('SYNTHETIC_TEST_KEY_BODY_DO_NOT_USE');
  });

  it('detects and decodes Base64, Base32, and URL-encoded strings', () => {
    const b64 = Buffer.from('ForensicMarker:hidden-note', 'utf8').toString('base64');
    const b64Res = analyzeEncodedText(b64);
    expect(b64Res?.encoding).toBe('base64');
    expect(b64Res?.decodedText).toContain('ForensicMarker:hidden-note');

    // "hello world!" in Base32 = NBSWY3DPEB3W64TMMQQQ====
    const b32Res = analyzeEncodedText('NBSWY3DPEB3W64TMMQQQ====');
    expect(b32Res?.encoding).toBe('base32');
    expect(b32Res?.decodedText).toContain('hello world!');

    const urlRes = analyzeEncodedText('comment%3Dhello%20world%26flag%3D1');
    expect(urlRes?.encoding).toBe('url');
    expect(urlRes?.decodedText).toBe('comment=hello world&flag=1');
  });

  it('extracts PNG tEXt and zTXt chunks and decodes encoded metadata', () => {
    const b64Note = Buffer.from('Author:StegoLabTestNote', 'utf8').toString('base64');
    const textChunk = makePngChunk('tEXt', Buffer.from(`Comment\0${b64Note}`, 'latin1'));
    const ztxtCompressed = zlib.deflateSync(Buffer.from('Software=UnitTestTool', 'utf8'));
    const ztxtChunk = makePngChunk(
      'zTXt',
      Buffer.concat([Buffer.from('Software\0\0', 'latin1'), ztxtCompressed]),
    );

    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      makePngChunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
      textChunk,
      ztxtChunk,
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);

    const res = analyzePngChunks(png);
    expect(res.findings.some((f) => f.includes('BASE64-encoded') && f.includes('Author:StegoLabTestNote'))).toBe(true);
    expect(res.findings.some((f) => f.includes('PNG zTXt "Software"') && f.includes('Software=UnitTestTool'))).toBe(true);
  });

  it('extracts GIF 0xFE comment extension text', () => {
    const comment = Buffer.from('GIF-test-comment', 'ascii');
    const gif = Buffer.concat([
      Buffer.from('GIF89a', 'ascii'),
      Buffer.from([0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00]),
      Buffer.from([0x21, 0xfe, comment.length]),
      comment,
      Buffer.from([0x00, 0x3b]),
    ]);

    const res = analyzeGifStructure(gif);
    expect(res.findings.some((f) => f.includes('GIF-test-comment'))).toBe(true);
  });

  it('parses structured ExifTool JSON output and handles malformed output gracefully', () => {
    const json = JSON.stringify([
      {
        SourceFile: '/tmp/secret-path.jpg',
        'System:FileName': 'secret-path.jpg',
        'File:FileType': 'JPEG',
        'File:MIMEType': 'image/jpeg',
        'File:ImageWidth': 1920,
        'File:ImageHeight': 1080,
        'EXIF:Make': 'Canon',
        'EXIF:Model': 'EOS R5',
        'EXIF:GPSLatitude': 37.7749,
        'EXIF:GPSLongitude': -122.4194,
        'JPEG:Comment': Buffer.from('password=SuperSecretValue123', 'utf8').toString('hex'),
      },
    ]);

    const findings = parseExiftoolJson(json);
    expect(findings.some((f) => f.includes('EXIF:Make: Canon'))).toBe(true);
    expect(findings.some((f) => f.includes('EXIF:GPSLatitude: 37.7749'))).toBe(true);
    expect(findings.some((f) => f.includes('HEX-encoded') && f.includes('[REDACTED]'))).toBe(true);
    expect(findings.join('\n')).not.toContain('SuperSecretValue123');

    // Malformed JSON fallback does not crash
    const fallback = parseExiftoolJson('Error: Unsupported file format');
    expect(fallback).toEqual(['Error: Unsupported file format']);
  });

  it('caps oversized PNG zTXt compressed payloads to prevent decompression bombs', () => {
    const huge = Buffer.alloc(128 * 1024, 0x41);
    const compressed = zlib.deflateSync(huge);
    const ztxt = makePngChunk(
      'zTXt',
      Buffer.concat([Buffer.from('Bomb\0\0', 'latin1'), compressed]),
    );
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      makePngChunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
      ztxt,
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);

    const res = analyzePngChunks(png);
    expect(res.findings.some((f) => f.includes('exceeded limit or failed inflation'))).toBe(true);
  });
});
