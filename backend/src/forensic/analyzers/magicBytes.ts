import { detectImageMagicBytes } from '../../utils/fileSecurity.js';
import type { ToolResultItem } from '../types.js';

export function analyzeMagicBytes(buf: Buffer): ToolResultItem {
  const start = Date.now();
  const headerHex = buf.subarray(0, 16).toString('hex').match(/.{1,2}/g)?.join(' ') ?? '';
  const detected = detectImageMagicBytes(buf.subarray(0, 16));

  const findings: string[] = [];
  if (detected) {
    findings.push(`Matched ${detected.type.toUpperCase()} signature (${detected.mime})`);
  } else {
    findings.push('File header does not match any supported image magic-byte signature');
  }

  return {
    tool: 'native:magic-bytes',
    category: 'integrity',
    status: 'completed',
    summary: detected
      ? `Verified ${detected.type.toUpperCase()} magic-byte header`
      : 'Unrecognized magic-byte header',
    findings,
    rawOutput: `Header (16 bytes): ${headerHex}\nDetected: ${detected ? `${detected.type} (${detected.mime})` : 'unknown'}`,
    durationMs: Date.now() - start,
  };
}
