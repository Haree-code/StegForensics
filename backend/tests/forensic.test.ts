import { describe, it, expect, afterAll } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyzeMagicBytes } from '../src/forensic/analyzers/magicBytes.js';
import {
  analyzeEofTrailingData,
  analyzeGifStructure,
  analyzeJpegMarkers,
  analyzePngChunks,
  analyzePngCrc,
} from '../src/forensic/analyzers/imageStructure.js';
import { analyzeRegionEntropy, analyzeShannonEntropy } from '../src/forensic/analyzers/entropy.js';
import {
  analyzeEmbeddedSignatures,
  analyzePrintableStrings,
} from '../src/forensic/analyzers/stringsAndSignatures.js';
import { runExternalTool } from '../src/forensic/tools/runner.js';
import { runForensicPipeline } from '../src/forensic/orchestrator/orchestrator.js';

// Minimal valid 1x1 PNG (with valid IHDR, IDAT, IEND CRCs)
const VALID_1X1_PNG = (() => {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let c = 0xffffffff;
    for (let i = 0; i < typeAndData.length; i++) c = crcTable[(c ^ typeAndData[i]) & 0xff] ^ (c >>> 8);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, typeAndData, crc]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
    chunk('IDAT', Buffer.from('08d763f8ffff3f0005fe02fe', 'hex')),
    chunk('IEND', Buffer.alloc(0)),
  ]);
})();

describe('B4 Forensic Engine', () => {
  const tempFiles: string[] = [];

  afterAll(async () => {
    await Promise.all(
      tempFiles.map((f) => fs.unlink(f).catch(() => undefined)),
    );
  });

  it('identifies magic bytes accurately', () => {
    const res = analyzeMagicBytes(VALID_1X1_PNG);
    expect(res.status).toBe('completed');
    expect(res.findings[0]).toContain('PNG');
  });

  it('validates PNG chunks and detects corrupted CRCs', () => {
    const okChunks = analyzePngChunks(VALID_1X1_PNG);
    expect(okChunks.status).toBe('completed');
    expect(okChunks.summary).toContain('3 PNG chunk(s)');

    const okCrc = analyzePngCrc(VALID_1X1_PNG);
    expect(okCrc.findings).toHaveLength(0);

    const corrupted = Buffer.from(VALID_1X1_PNG);
    corrupted[corrupted.length - 1] ^= 0xff; // flip last byte of IEND CRC
    const badCrc = analyzePngCrc(corrupted);
    expect(badCrc.findings.length).toBeGreaterThan(0);
    expect(badCrc.findings[0]).toContain('CRC mismatch');
  });

  it('detects trailing data after PNG EOF and embedded ZIP signatures', () => {
    const zipPayload = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('flag{hidden_zip_payload}'),
    ]);
    const combined = Buffer.concat([VALID_1X1_PNG, zipPayload]);

    const eof = analyzeEofTrailingData(combined, 'png');
    expect(eof.findings[0]).toContain(`${zipPayload.length} trailing byte(s)`);

    const embedded = analyzeEmbeddedSignatures(combined);
    expect(embedded.findings[0]).toContain('Embedded ZIP');

    const strings = analyzePrintableStrings(combined);
    expect(strings.findings.some((f) => f.includes('flag{hidden_zip_payload}'))).toBe(true);
  });

  it('inspects JPEG markers including COM comment and trailing data', () => {
    const comment = Buffer.from('secret-note');
    const comLen = Buffer.alloc(2);
    comLen.writeUInt16BE(comment.length + 2);
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      Buffer.from([0xff, 0xfe]),
      comLen,
      comment,
      Buffer.from([0xff, 0xd9]),
      Buffer.from('EXTRA'),
    ]);

    const markers = analyzeJpegMarkers(jpeg);
    expect(markers.findings[0]).toContain('secret-note');

    const eof = analyzeEofTrailingData(jpeg, 'jpeg');
    expect(eof.findings[0]).toContain('5 trailing byte(s)');
  });

  it('inspects GIF89a structure', () => {
    const gif = Buffer.from([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
      0x01, 0x00, 0x01, 0x00, // 1x1
      0x00, 0x00, 0x00, // no GCT
      0x3b, // trailer
    ]);
    const res = analyzeGifStructure(gif);
    expect(res.status).toBe('completed');
    expect(res.summary).toContain('GIF89a (1x1)');
    expect(res.summary).toContain('trailer present');
  });

  it('computes Shannon entropy and region entropy without fabrication', () => {
    const zeros = Buffer.alloc(2048, 0);
    const low = analyzeShannonEntropy(zeros);
    expect(low.summary).toContain('0.0000');

    const randomBuf = crypto.randomBytes(65_536);
    const high = analyzeShannonEntropy(randomBuf);
    expect(high.findings.length).toBeGreaterThan(0);

    const regions = analyzeRegionEntropy(randomBuf, 4);
    expect(regions.status).toBe('completed');
    expect(regions.summary).toContain('4 region(s)');
  });

  it('returns not_installed when an external binary is missing', async () => {
    const res = await runExternalTool({
      tool: 'nonexistent-forensic-tool',
      binary: 'definitely-not-installed-binary-xyz-12345',
      category: 'metadata',
      args: ['--version'],
    });
    expect(res.status).toBe('not_installed');
    expect(res.rawOutput).toBeNull();
    expect(res.findings).toEqual([]);
  });

  it('runs the forensic orchestrator end-to-end and supports AbortController cancellation', async () => {
    const tmpPath = path.join(os.tmpdir(), `stego-test-${crypto.randomUUID()}.png`);
    tempFiles.push(tmpPath);
    await fs.writeFile(tmpPath, VALID_1X1_PNG);

    const stages: string[] = [];
    const output = await runForensicPipeline({
      filePath: tmpPath,
      originalFilename: 'sample.png',
      onStage: (u) => {
        stages.push(`${u.stage}:${u.status}`);
      },
    });

    expect(output.detectedType).toBe('png');
    expect(output.tools.some((t) => t.tool === 'native:png-crc' && t.status === 'completed')).toBe(true);
    expect(stages).toContain('identification:completed');
    expect(stages).toContain('aggregation:completed');

    const ac = new AbortController();
    ac.abort();
    await expect(
      runForensicPipeline({ filePath: tmpPath, signal: ac.signal }),
    ).rejects.toThrow();
  });

  it('handles empty and malformed buffers safely without throwing', () => {
    const empty = Buffer.alloc(0);
    expect(analyzeMagicBytes(empty).status).toBe('completed');
    expect(analyzeShannonEntropy(empty).status).toBe('completed');
    expect(analyzeRegionEntropy(empty).status).toBe('completed');
    expect(analyzePngChunks(Buffer.from([0x89, 0x50, 0x4e, 0x47])).status).toBe('completed');
  });
});
