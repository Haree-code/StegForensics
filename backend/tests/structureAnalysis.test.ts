import { describe, it, expect } from 'vitest';
import {
  analyzeGifStructure,
  analyzeJpegMarkers,
  analyzePngChunks,
} from '../src/forensic/analyzers/imageStructure.js';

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

describe('F3 JPEG, PNG, and GIF Structure Analysis', () => {
  it('inspects JPEG SOF0, DQT, APP0, byte-stuffed SOS scan data, and trailing data', () => {
    const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]);
    const dqt = Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x00, 0x01]);
    const sof0 = Buffer.from([0xff, 0xc0, 0x00, 0x09, 0x08, 0x00, 0x10, 0x00, 0x20, 0x03, 0x01]);
    const sos = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x00]);
    // FF 00 byte-stuffed inside scan data followed by real EOI FF D9 + 3 trailing bytes
    const scanData = Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd9, 0xaa, 0xbb, 0xcc]);

    const jpeg = Buffer.concat([
      Buffer.from('PRE'), // 3 bytes before SOI
      Buffer.from([0xff, 0xd8]),
      app0,
      dqt,
      sof0,
      sos,
      scanData,
    ]);

    const res = analyzeJpegMarkers(jpeg);
    expect(res.status).toBe('completed');
    expect(res.summary).toContain('EOI valid');
    expect(res.findings.some((f) => f.includes('3 byte(s) before JPEG SOI'))).toBe(true);
    expect(res.findings.some((f) => f.includes('SOF0 (Baseline): 32x16, precision=8-bit'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Quantization tables (DQT): 1'))).toBe(true);
    expect(res.findings.some((f) => f.includes('3 byte(s) after JPEG EOI'))).toBe(true);
  });

  it('detects missing EOI and malformed JPEG segment length', () => {
    const badJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x50, 0x01, 0x02]);
    const res = analyzeJpegMarkers(badJpeg);
    expect(res.findings.some((f) => f.includes('Malformed JPEG segment FFE1'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Missing or malformed JPEG EOI'))).toBe(true);
  });

  it('detects PNG IHDR dimensions, alpha channel, duplicate critical chunks, and eXIf', () => {
    const ihdrData = Buffer.from('00000010000000200806000000', 'hex'); // 16x32, 8-bit, colorType=6 (RGBA)
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      makePngChunk('IHDR', ihdrData),
      makePngChunk('IHDR', ihdrData), // duplicate IHDR
      makePngChunk('eXIf', Buffer.from('49492a00', 'hex')),
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);

    const res = analyzePngChunks(png);
    expect(res.findings.some((f) => f.includes('IHDR: 16x32, bitDepth=8, colorType=6'))).toBe(true);
    expect(res.findings.some((f) => f.includes('alpha channel (colorType=6)'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Duplicate critical chunk IHDR'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Embedded EXIF metadata chunk (eXIf'))).toBe(true);
  });

  it('detects missing GIF trailer', () => {
    const gifNoTrailer = Buffer.from([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
      0x01, 0x00, 0x01, 0x00,
      0x00, 0x00, 0x00,
    ]);
    const res = analyzeGifStructure(gifNoTrailer);
    expect(res.summary).toContain('trailer missing');
  });
});
