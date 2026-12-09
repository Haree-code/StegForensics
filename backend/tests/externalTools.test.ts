import { describe, it, expect, afterEach } from 'vitest';
import { runExternalTool, truncateToolOutput } from '../src/forensic/tools/runner.js';
import { buildSteghideSpec } from '../src/forensic/tools/externalTools.js';
import { setToolAvailabilityForTest } from '../src/forensic/tools/toolRegistry.js';

describe('F5 External Forensic Tools', () => {
  afterEach(() => {
    setToolAvailabilityForTest(null, true);
  });

  it('uses startup registry cache to short-circuit unavailable tools as not_installed', async () => {
    setToolAvailabilityForTest({
      tool: 'binwalk',
      binary: 'binwalk',
      available: false,
      version: null,
      checkedAt: new Date().toISOString(),
    });

    const res = await runExternalTool({
      tool: 'binwalk',
      binary: 'binwalk',
      category: 'embedded_files',
      args: ['sample.png'],
    });

    expect(res.status).toBe('not_installed');
    expect(res.summary).toBe('Required forensic tool is unavailable');
    expect(res.rawOutput).toBeNull();
  });

  it('distinguishes timeout from caller cancellation', async () => {
    const timeoutRes = await runExternalTool(
      {
        tool: 'slow-tool',
        binary: process.execPath,
        category: 'metadata',
        args: ['-e', 'setTimeout(() => {}, 5000)'],
      },
      undefined,
      { timeoutMs: 80 },
    );
    expect(timeoutRes.status).toBe('timeout');

    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    const cancelRes = await runExternalTool(
      {
        tool: 'slow-tool',
        binary: process.execPath,
        category: 'metadata',
        args: ['-e', 'setTimeout(() => {}, 5000)'],
      },
      ac.signal,
      { timeoutMs: 5000 },
    );
    expect(cancelRes.status).toBe('cancelled');
  });

  it('truncates oversized tool output at configured byte limit', () => {
    const big = 'A'.repeat(2048);
    const truncated = truncateToolOutput(big, 128);
    expect(truncated).toContain('[output truncated]');
    expect(truncated.length).toBeLessThan(200);
  });

  it('interprets steghide passphrase/no-data exit code without claiming clean file', () => {
    const spec = buildSteghideSpec('sample.jpg');
    const interpreted = spec.interpretNonZeroExit!(
      1,
      '',
      'steghide: could not extract any data with that passphrase!',
    );
    expect(interpreted.status).toBe('completed');
    expect(interpreted.summary).toContain('cannot rule out hidden content');
    expect(interpreted.findings).toEqual([]);
  });
});
