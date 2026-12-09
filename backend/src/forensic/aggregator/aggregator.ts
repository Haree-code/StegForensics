import type {
  DetectedFormat,
  FindingConfidence,
  FindingSeverity,
  ToolResultItem,
} from '../types.js';

function extractOffsets(findings: string[]): number[] {
  const offsets = new Set<number>();
  for (const f of findings) {
    const matches = f.matchAll(/\boffset[=\s]+(\d+)/gi);
    for (const m of matches) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n)) offsets.add(n);
    }
  }
  return [...offsets].sort((a, b) => a - b);
}

export function classifyToolResult(item: ToolResultItem): ToolResultItem {
  const toolAvailable = item.status !== 'not_installed';
  const offsets = extractOffsets(item.findings);

  if (item.status === 'not_installed' || item.status === 'skipped' || item.status === 'cancelled') {
    return {
      ...item,
      severity: 'informational',
      confidence: 'confirmed',
      evidence: [],
      offsets,
      toolAvailable,
      error: item.status === 'not_installed' ? 'Tool binary not installed' : null,
    };
  }

  if (item.status === 'failed' || item.status === 'timeout') {
    return {
      ...item,
      severity: 'informational',
      confidence: 'low',
      evidence: [],
      offsets,
      toolAvailable,
      error: item.summary ?? 'Tool execution failed',
    };
  }

  const joined = item.findings.join('\n');
  let severity: FindingSeverity = 'informational';
  let confidence: FindingConfidence = 'high';

  if (/PEM Private Key|REDACTED SECRET MATERIAL|Credential \/ Token indicator/i.test(joined)) {
    severity = 'critical';
    confidence = 'confirmed';
  } else if (
    (/Embedded (?:PE|ELF)\b/i.test(joined) && /structureVerified=true|confidence=high/i.test(joined)) ||
    /Trailing data contains (?:PE|ELF)\b/i.test(joined)
  ) {
    severity = 'high';
    confidence = 'high';
  } else if (
    /structureVerified=true|confidence=high/i.test(joined) ||
    /CRC mismatch|Malformed|Missing or malformed JPEG EOI|trailing byte\(s\)|(?:HEX|BASE64|BASE32|URL)-encoded|before JPEG SOI/i.test(
      joined,
    )
  ) {
    severity = 'medium';
    confidence = /CRC mismatch|trailing byte\(s\)|(?:HEX|BASE64|BASE32|URL)-encoded/i.test(joined)
      ? 'confirmed'
      : 'medium';
  } else if (item.findings.length > 0 && /alpha channel|LSB bit-1|confidence=low|Non-standard|Unknown/i.test(joined)) {
    severity = 'low';
    confidence = 'low';
  }

  return {
    ...item,
    severity,
    confidence,
    evidence: item.findings.slice(0, 10),
    offsets,
    toolAvailable,
    error: null,
  };
}

export function aggregateResults(format: DetectedFormat, tools: ToolResultItem[]): string {
  const classified = tools.map(classifyToolResult);
  const completed = classified.filter((t) => t.status === 'completed');
  const unavailable = classified.filter((t) => t.status === 'not_installed');
  const failedOrTimeout = classified.filter((t) => t.status === 'failed' || t.status === 'timeout');

  const critical = classified.filter((t) => t.severity === 'critical');
  const high = classified.filter((t) => t.severity === 'high');
  const medium = classified.filter((t) => t.severity === 'medium');
  const totalFindings = completed.reduce((sum, t) => sum + t.findings.length, 0);

  const parts: string[] = [
    `Identified format: ${format.toUpperCase()}.`,
    `Completed ${completed.length} analyzer(s) (${unavailable.length} unavailable, ${failedOrTimeout.length} failed/timed out).`,
  ];

  if (critical.length > 0) {
    parts.push(`CRITICAL: ${critical.length} tool(s) detected sensitive/private-key material (redacted).`);
  }
  if (high.length > 0) {
    parts.push(`HIGH: ${high.length} tool(s) detected high-severity embedded/trailing artifacts.`);
  }
  if (medium.length > 0) {
    parts.push(`MEDIUM: ${medium.length} tool(s) reported structural anomalies, encoded payloads, or trailing data.`);
  }

  if (totalFindings === 0) {
    parts.push(
      'No anomalies were flagged by the executed analyzers; absence of findings does not guarantee the absence of hidden data.',
    );
  } else if (critical.length === 0 && high.length === 0 && medium.length === 0) {
    parts.push(`Recorded ${totalFindings} low/informational observation(s).`);
  }

  return parts.join(' ');
}
