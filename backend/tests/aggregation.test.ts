import { describe, it, expect } from 'vitest';
import { aggregateResults, classifyToolResult } from '../src/forensic/aggregator/aggregator.js';
import type { ToolResultItem } from '../src/forensic/types.js';

describe('F6 Result Aggregation, Severity & Confidence', () => {
  it('assigns critical severity with confirmed confidence to redacted PEM private keys', () => {
    const item: ToolResultItem = {
      tool: 'native:jpeg-markers',
      category: 'metadata',
      status: 'completed',
      summary: 'Inspected 3 JPEG marker segment(s)',
      findings: [
        'JPEG COM comment segment (3410 bytes, offset 20) contains HEX-encoded content [PEM Private Key (PRIVATE KEY)]: -----BEGIN PRIVATE KEY----- [REDACTED SECRET MATERIAL]',
      ],
      rawOutput: 'offset=20 marker=FFFE len=3410',
      durationMs: 2,
    };

    const classified = classifyToolResult(item);
    expect(classified.severity).toBe('critical');
    expect(classified.confidence).toBe('confirmed');
    expect(classified.offsets).toEqual([20]);
    expect(classified.toolAvailable).toBe(true);
  });

  it('assigns high severity to structurally verified embedded PE artifacts', () => {
    const item: ToolResultItem = {
      tool: 'native:embedded-signatures',
      category: 'embedded_files',
      status: 'completed',
      summary: 'Detected 1 embedded signature match(es)',
      findings: [
        'Embedded PE (MZ (PE)) at offset 512 — confidence=high, region=trailing_after_eof, structureVerified=true',
      ],
      rawOutput: 'offset=512 type=PE',
      durationMs: 1,
    };

    const classified = classifyToolResult(item);
    expect(classified.severity).toBe('high');
    expect(classified.confidence).toBe('high');
    expect(classified.offsets).toEqual([512]);
  });

  it('treats missing external tools and timeouts as informational limitations, never vulnerabilities', () => {
    const missing: ToolResultItem = {
      tool: 'binwalk',
      category: 'embedded_files',
      status: 'not_installed',
      summary: 'Required forensic tool is unavailable',
      findings: [],
      rawOutput: null,
      durationMs: 0,
    };
    const timedOut: ToolResultItem = {
      tool: 'stegoveritas',
      category: 'hidden_data',
      status: 'timeout',
      summary: 'stegoveritas timed out after 30000ms',
      findings: [],
      rawOutput: null,
      durationMs: 30000,
    };

    const cMissing = classifyToolResult(missing);
    expect(cMissing.severity).toBe('informational');
    expect(cMissing.toolAvailable).toBe(false);
    expect(cMissing.error).toBe('Tool binary not installed');

    const cTimeout = classifyToolResult(timedOut);
    expect(cTimeout.severity).toBe('informational');
    expect(cTimeout.toolAvailable).toBe(true);
    expect(cTimeout.error).toContain('timed out');
  });

  it('never claims a file is clean when no anomalies are detected', () => {
    const cleanCheck: ToolResultItem = {
      tool: 'native:magic-bytes',
      category: 'integrity',
      status: 'completed',
      summary: 'Verified PNG magic-byte header',
      findings: [],
      rawOutput: 'PNG',
      durationMs: 1,
    };
    const unavailable: ToolResultItem = {
      tool: 'zsteg',
      category: 'hidden_data',
      status: 'not_installed',
      summary: 'Required forensic tool is unavailable',
      findings: [],
      rawOutput: null,
      durationMs: 0,
    };

    const summary = aggregateResults('png', [cleanCheck, unavailable]);
    expect(summary).toContain('1 unavailable');
    expect(summary).toContain('does not guarantee the absence of hidden data');
    expect(summary.toLowerCase()).not.toContain('file is clean');
  });
});
