import { config } from '../../config/env.js';
import { analyzeEncodedText, redactSensitiveText } from '../analyzers/encodedContent.js';
import type { ExternalToolSpec } from './runner.js';

function binPath(configured: string, fallback: string): string {
  return configured && configured.length > 0 ? configured : fallback;
}

function nonEmptyLines(text: string, limit = 15): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, limit);
}

const EXIF_KEY_PRIORITY = [
  'FileType',
  'MIMEType',
  'FileSize',
  'ImageWidth',
  'ImageHeight',
  'ColorSpace',
  'ColorType',
  'BitDepth',
  'Compression',
  'Make',
  'Model',
  'Software',
  'HistorySoftwareAgent',
  'DateTimeOriginal',
  'CreateDate',
  'ModifyDate',
  'GPSLatitude',
  'GPSLongitude',
  'Comment',
  'UserComment',
  'ImageDescription',
];

export function parseExiftoolJson(stdout: string): string[] {
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (!Array.isArray(parsed) || parsed.length === 0 || typeof parsed[0] !== 'object' || parsed[0] === null) {
      return nonEmptyLines(stdout, 15);
    }

    const record = parsed[0] as Record<string, unknown>;
    const findings: string[] = [];

    for (const [fullKey, rawVal] of Object.entries(record)) {
      if (fullKey === 'SourceFile' || fullKey === 'Directory' || rawVal === null || rawVal === undefined) {
        continue;
      }
      const shortKey = fullKey.includes(':') ? fullKey.split(':').slice(1).join(':') : fullKey;
      const isPriority = EXIF_KEY_PRIORITY.includes(shortKey);
      const isMetadataGroup = /^(EXIF|IPTC|XMP|PNG|JPEG|GIF|Composite):/i.test(fullKey);
      if (!isPriority && !isMetadataGroup) continue;

      const strVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
      if (typeof rawVal === 'string') {
        const encoded = analyzeEncodedText(rawVal);
        if (encoded) {
          findings.push(
            `${fullKey}: [${encoded.encoding.toUpperCase()}-encoded${encoded.secretType ? ` ${encoded.secretType}` : ''}] ${encoded.redactedPreview}`,
          );
          continue;
        }
      }

      const safe = redactSensitiveText(strVal);
      findings.push(`${fullKey}: ${safe.redacted}`);
      if (findings.length >= 30) break;
    }

    return findings;
  } catch {
    return nonEmptyLines(stdout, 15);
  }
}

export function buildExiftoolSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'exiftool',
    binary: binPath(config.EXIFTOOL_PATH, 'exiftool'),
    category: 'metadata',
    args: ['-j', '-G1', '-n', filePath],
    parseFindings: (stdout) => parseExiftoolJson(stdout),
  };
}

export function buildFileSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'file',
    binary: binPath(config.FILE_BIN_PATH, 'file'),
    category: 'integrity',
    args: ['-b', filePath],
    parseFindings: (stdout) =>
      nonEmptyLines(stdout, 5).map((line) => {
        const commentMatch = /comment:\s*"([^"]+)"/i.exec(line);
        if (commentMatch) {
          const encoded = analyzeEncodedText(commentMatch[1]);
          if (encoded) {
            return line.replace(
              commentMatch[1],
              `[${encoded.encoding.toUpperCase()}-encoded${encoded.secretType ? ` ${encoded.secretType}` : ''}] ${encoded.redactedPreview}`,
            );
          }
        }
        return redactSensitiveText(line).redacted;
      }),
  };
}

export function buildBinwalkSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'binwalk',
    binary: binPath(config.BINWALK_PATH, 'binwalk'),
    category: 'embedded_files',
    args: ['--quiet', filePath],
    parseFindings: (stdout) =>
      nonEmptyLines(stdout, 20).filter((l) => /^\d+\s+0x[0-9A-Fa-f]+/.test(l)),
  };
}

export function buildStringsSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'strings',
    binary: binPath(config.STRINGS_PATH, 'strings'),
    category: 'metadata',
    args: ['-n', '8', filePath],
    parseFindings: (stdout) =>
      nonEmptyLines(stdout, 200)
        .filter((l) => /(https?:\/\/|flag\{|ctf\{|pass|secret|-----BEGIN)/i.test(l))
        .slice(0, 15),
  };
}

export function buildPngcheckSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'pngcheck',
    binary: binPath(config.PNGCHECK_PATH, 'pngcheck'),
    category: 'integrity',
    args: ['-v', filePath],
    parseFindings: (stdout, stderr) =>
      nonEmptyLines(`${stdout}\n${stderr}`, 20).filter((l) =>
        /(ERROR|WARN|additional data|CRC error)/i.test(l),
      ),
  };
}

export function buildZstegSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'zsteg',
    binary: binPath(config.ZSTEG_PATH, 'zsteg'),
    category: 'hidden_data',
    args: [filePath],
    parseFindings: (stdout) =>
      nonEmptyLines(stdout, 20).filter((l) => /\.\.\s+(text|file|zlib|extradata):/i.test(l)),
  };
}

export function buildSteghideSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'steghide',
    binary: binPath(config.STEGHIDE_PATH, 'steghide'),
    category: 'hidden_data',
    args: ['info', '-p', '', filePath],
    parseFindings: (stdout, stderr) =>
      nonEmptyLines(`${stdout}\n${stderr}`, 15).filter((l) =>
        /(embedded file|capacity)/i.test(l),
      ),
    interpretNonZeroExit: (code, stdout, stderr) => {
      const combined = `${stdout}\n${stderr}`;
      if (/could not extract|enter passphrase|wrong passphrase/i.test(combined)) {
        return {
          status: 'completed',
          summary:
            'No unencrypted embedded data found (passphrase may be required — cannot rule out hidden content)',
          findings: [],
        };
      }
      return {
        status: 'failed',
        summary: `steghide exited with code ${code}`,
        findings: [],
      };
    },
  };
}

export function buildStegoveritasSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'stegoveritas',
    binary: binPath(config.STEGOVERITAS_PATH, 'stegoveritas'),
    category: 'hidden_data',
    args: ['-meta', '-trailing', filePath],
    parseFindings: (stdout) => nonEmptyLines(stdout, 15),
  };
}

export function buildForemostSpec(filePath: string): ExternalToolSpec {
  return {
    tool: 'foremost',
    binary: binPath(config.FOREMOST_PATH, 'foremost'),
    category: 'embedded_files',
    args: ['-T', '-i', filePath],
    parseFindings: (stdout, stderr) => nonEmptyLines(`${stdout}\n${stderr}`, 15),
  };
}
