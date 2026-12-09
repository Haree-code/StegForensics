import type { DetectedFormat, ToolResultItem } from '../types.js';

function computeShannonEntropy(slice: Buffer): number {
  if (slice.length === 0) return 0;
  const counts = new Uint32Array(256);
  for (let i = 0; i < slice.length; i++) {
    counts[slice[i]] += 1;
  }
  let entropy = 0;
  const len = slice.length;
  for (let i = 0; i < 256; i++) {
    const c = counts[i];
    if (c === 0) continue;
    const p = c / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

const COMPRESSED_FORMATS = new Set<DetectedFormat>(['png', 'jpeg', 'gif', 'webp']);

export function analyzeShannonEntropy(buf: Buffer, format: DetectedFormat = 'unknown'): ToolResultItem {
  const start = Date.now();
  const entropy = computeShannonEntropy(buf);
  const findings: string[] = [];

  if (entropy >= 7.95) {
    if (COMPRESSED_FORMATS.has(format)) {
      findings.push(
        `High global entropy (${entropy.toFixed(4)} bits/byte) — ${format.toUpperCase()} uses compression, so high entropy alone is not proof of steganography`,
      );
    } else {
      findings.push(
        `Very high global Shannon entropy (${entropy.toFixed(4)} bits/byte) for ${format.toUpperCase()} — unusual for uncompressed format; may indicate encrypted or packed data`,
      );
    }
  } else if (entropy <= 1.0 && buf.length > 64) {
    findings.push(`Unusually low global Shannon entropy (${entropy.toFixed(4)} bits/byte)`);
  }

  return {
    tool: 'native:shannon-entropy',
    category: 'hidden_data',
    status: 'completed',
    summary: `Global Shannon entropy: ${entropy.toFixed(4)} / 8.0000 bits/byte`,
    findings,
    rawOutput: `bytes=${buf.length}\nformat=${format}\nshannonEntropy=${entropy.toFixed(6)}`,
    durationMs: Date.now() - start,
  };
}

export function analyzeRegionEntropy(
  buf: Buffer,
  regionCountOrSize = 8,
  options: { regionSizeBytes?: number } = {},
): ToolResultItem {
  const start = Date.now();
  if (buf.length === 0) {
    return {
      tool: 'native:region-entropy',
      category: 'hidden_data',
      status: 'completed',
      summary: 'Empty buffer',
      findings: [],
      rawOutput: null,
      durationMs: Date.now() - start,
    };
  }

  const rows: { index: number; start: number; end: number; entropy: number }[] = [];

  if (options.regionSizeBytes && options.regionSizeBytes > 0) {
    const step = Math.max(64, options.regionSizeBytes);
    const maxRegions = 64;
    let index = 0;
    for (let offset = 0; offset < buf.length && index < maxRegions; offset += step) {
      const end = Math.min(buf.length, offset + step);
      rows.push({
        index: index++,
        start: offset,
        end,
        entropy: computeShannonEntropy(buf.subarray(offset, end)),
      });
    }
  } else {
    const effectiveRegions = Math.min(Math.max(1, regionCountOrCount(regionCountOrSize)), buf.length);
    const regionSize = Math.floor(buf.length / effectiveRegions);
    for (let i = 0; i < effectiveRegions; i++) {
      const begin = i * regionSize;
      const end = i === effectiveRegions - 1 ? buf.length : (i + 1) * regionSize;
      rows.push({
        index: i,
        start: begin,
        end,
        entropy: computeShannonEntropy(buf.subarray(begin, end)),
      });
    }
  }

  const values = rows.map((r) => r.entropy);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length;
  const stdDev = Math.sqrt(variance);

  const findings = rows
    .filter((r) => r.entropy >= 7.95)
    .map((r) => `High-entropy region #${r.index} (offset ${r.start}..${r.end}): ${r.entropy.toFixed(4)} bits/byte`);

  return {
    tool: 'native:region-entropy',
    category: 'hidden_data',
    status: 'completed',
    summary: `Analyzed ${rows.length} region(s); range ${min.toFixed(2)}–${max.toFixed(2)}, mean ${mean.toFixed(2)} (σ=${stdDev.toFixed(2)})`,
    findings,
    rawOutput: rows.map((r) => `region[${r.index}] ${r.start}..${r.end}: ${r.entropy.toFixed(4)}`).join('\n'),
    durationMs: Date.now() - start,
  };
}

function regionCountOrCount(n: number): number {
  return Number.isFinite(n) ? Math.min(64, Math.floor(n)) : 8;
}
