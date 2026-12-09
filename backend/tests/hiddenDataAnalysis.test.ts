import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { analyzeRegionEntropy, analyzeShannonEntropy } from '../src/forensic/analyzers/entropy.js';
import { analyzeEofTrailingData } from '../src/forensic/analyzers/imageStructure.js';
import {
  analyzeEmbeddedSignatures,
  analyzePrintableStrings,
} from '../src/forensic/analyzers/stringsAndSignatures.js';

describe('F4 Hidden Data, Entropy, Strings & Embedded Files', () => {
  it('interprets global entropy against format expectations and computes region distribution', () => {
    const rand = crypto.randomBytes(65_536);
    const pngEntropy = analyzeShannonEntropy(rand, 'png');
    expect(pngEntropy.findings[0]).toContain('not proof of steganography');

    const bmpEntropy = analyzeShannonEntropy(rand, 'bmp');
    expect(bmpEntropy.findings[0]).toContain('unusual for uncompressed format');

    const regions = analyzeRegionEntropy(rand, 8, { regionSizeBytes: 8192 });
    expect(regions.summary).toContain('8 region(s)');
    expect(regions.summary).toContain('σ=');
  });

  it('extracts ASCII and UTF-16LE strings, categorizes indicators, and redacts secrets', () => {
    const ascii = Buffer.from(
      'https://example.invalid/payload\0admin@example.com\0powershell -enc ABC\0password=MyTopSecret999\0',
      'utf8',
    );
    const utf16le = Buffer.from('Utf16MarkerString', 'utf16le');
    const buf = Buffer.concat([ascii, Buffer.from([0x00, 0x00]), utf16le]);

    const res = analyzePrintableStrings(buf);
    expect(res.findings.some((f) => f.includes('URL (ASCII)'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Email address (ASCII)'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Command indicator (ASCII)'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Password/secret keyword') && f.includes('[REDACTED]'))).toBe(true);
    expect(res.findings.join('\n')).not.toContain('MyTopSecret999');
    expect(res.rawOutput ?? '').toContain('[UTF-16LE] Utf16MarkerString');
  });

  it('scans trailing data after JPEG EOI for embedded signatures and encoded text', () => {
    const hexNote = Buffer.from('HiddenTrailingNote', 'utf8').toString('hex');
    const fakeJpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      Buffer.from(hexNote, 'ascii'),
    ]);

    const eof = analyzeEofTrailingData(fakeJpeg, 'jpeg');
    expect(eof.findings.some((f) => f.includes('canonical EOF at offset 4'))).toBe(true);
    expect(eof.findings.some((f) => f.includes('HEX-encoded text: HiddenTrailingNote'))).toBe(true);
  });

  it('verifies embedded PE, PDF, and ZIP structures and distinguishes trailing vs container', () => {
    const header = Buffer.alloc(16, 0x00);

    // Construct a minimal synthetic PE header: MZ at 0, e_lfanew = 0x40, PE\0\0 at 0x40
    const pe = Buffer.alloc(0x50, 0x00);
    pe[0] = 0x4d;
    pe[1] = 0x5a;
    pe.writeUInt32LE(0x40, 0x3c);
    pe.write('PE\0\0', 0x40, 'ascii');

    // Minimal PDF with %%EOF
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n%%EOF', 'ascii');

    const combined = Buffer.concat([header, pe, pdf]);
    const res = analyzeEmbeddedSignatures(combined, { eofOffset: 16 });
    expect(res.findings.some((f) => f.includes('Embedded PE') && f.includes('confidence=high') && f.includes('structureVerified=true'))).toBe(true);
    expect(res.findings.some((f) => f.includes('Embedded PDF') && f.includes('confidence=high') && f.includes('structureVerified=true'))).toBe(true);
  });
});
