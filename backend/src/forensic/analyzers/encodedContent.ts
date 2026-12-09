export type DetectedEncoding = 'hex' | 'base64' | 'base32' | 'url' | 'utf8';

export interface EncodedAnalysisResult {
  encoding: DetectedEncoding;
  decodedText: string;
  isSecretMaterial: boolean;
  secretType: string | null;
  redactedPreview: string;
  originalPreview: string;
  depth: number;
}

const MAX_INPUT_BYTES = 131_072; // 128 KiB
const MAX_DECODED_BYTES = 65_536; // 64 KiB
const MAX_DECODE_DEPTH = 2;

const PEM_REGEX = /-----BEGIN ([A-Z0-9 ]{2,40})-----/;
const SECRET_PATTERN_REGEX =
  /(-----BEGIN [A-Z0-9 ]+-----|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|(?:password|passwd|secret|api_key|apikey|private_key|access_token)\s*[:=]\s*\S+)/i;

export function redactSensitiveText(text: string): {
  redacted: string;
  isSecret: boolean;
  secretType: string | null;
} {
  const pemMatch = PEM_REGEX.exec(text);
  if (pemMatch) {
    const label = pemMatch[1].trim();
    const isPrivate = /PRIVATE KEY|RSA|EC|OPENSSH|PGP PRIVATE/i.test(label);
    return {
      redacted: `-----BEGIN ${label}----- [REDACTED SECRET MATERIAL (${text.length} chars)]`,
      isSecret: isPrivate || /CERTIFICATE/i.test(label),
      secretType: isPrivate ? `PEM Private Key (${label})` : `PEM Block (${label})`,
    };
  }

  if (SECRET_PATTERN_REGEX.test(text)) {
    const masked = text.replace(
      /((?:password|passwd|secret|api_key|apikey|private_key|access_token)\s*[:=]\s*)(\S+)/gi,
      '$1[REDACTED]',
    ).replace(/AKIA[0-9A-Z]{16}/g, 'AKIA[REDACTED]')
      .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, 'eyJ[REDACTED_JWT]');
    return {
      redacted: masked.slice(0, 240),
      isSecret: true,
      secretType: 'Credential / Token indicator',
    };
  }

  return {
    redacted: text.replace(/[^\x20-\x7e\n\r\t]/g, '.').slice(0, 240),
    isSecret: false,
    secretType: null,
  };
}

function isMostlyPrintable(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  let printable = 0;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if ((b >= 0x20 && b <= 0x7e) || b === 0x09 || b === 0x0a || b === 0x0d) {
      printable += 1;
    }
  }
  return printable / buf.length >= 0.85;
}

function tryDecodeHex(input: string): string | null {
  const cleaned = input.replace(/[\s:]/g, '');
  if (cleaned.length < 16 || cleaned.length % 2 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(cleaned)) return null;
  const maxHexChars = MAX_DECODED_BYTES * 2;
  const slice = cleaned.slice(0, maxHexChars);
  const buf = Buffer.from(slice, 'hex');
  if (!isMostlyPrintable(buf)) return null;
  return buf.toString('utf8');
}

function tryDecodeBase64(input: string): string | null {
  const cleaned = input.replace(/\s+/g, '');
  if (cleaned.length < 16 || cleaned.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
  // Avoid false positives on plain hex strings that happen to be multiples of 4
  if (/^[0-9a-fA-F]+$/.test(cleaned)) return null;
  const buf = Buffer.from(cleaned.slice(0, Math.ceil((MAX_DECODED_BYTES * 4) / 3)), 'base64');
  if (buf.length < 6 || !isMostlyPrintable(buf)) return null;
  return buf.toString('utf8');
}

function tryDecodeBase32(input: string): string | null {
  const cleaned = input.replace(/\s+/g, '').toUpperCase();
  if (cleaned.length < 16 || cleaned.length % 8 !== 0) return null;
  if (!/^[A-Z2-7]+=*$/.test(cleaned)) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    if (ch === '=') break;
    const idx = alphabet.indexOf(ch);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
      if (out.length >= MAX_DECODED_BYTES) break;
    }
  }
  const buf = Buffer.from(out);
  if (buf.length < 6 || !isMostlyPrintable(buf)) return null;
  return buf.toString('utf8');
}

function tryDecodeUrl(input: string): string | null {
  const matches = input.match(/%[0-9A-Fa-f]{2}/g);
  if (!matches || matches.length < 3) return null;
  try {
    const decoded = decodeURIComponent(input.slice(0, MAX_INPUT_BYTES));
    return decoded !== input ? decoded.slice(0, MAX_DECODED_BYTES) : null;
  } catch {
    return null;
  }
}

export function analyzeEncodedText(rawInput: string, depth = 1): EncodedAnalysisResult | null {
  if (!rawInput || depth > MAX_DECODE_DEPTH) return null;
  const trimmed = rawInput.trim().slice(0, MAX_INPUT_BYTES);
  if (trimmed.length < 8) return null;

  // Check if plaintext itself contains secret/PEM material first
  const plainSecret = redactSensitiveText(trimmed);
  if (plainSecret.isSecret && depth === 1) {
    return {
      encoding: 'utf8',
      decodedText: plainSecret.redacted,
      isSecretMaterial: true,
      secretType: plainSecret.secretType,
      redactedPreview: plainSecret.redacted,
      originalPreview: plainSecret.redacted,
      depth: 0,
    };
  }

  const attempts: Array<{ encoding: DetectedEncoding; fn: (s: string) => string | null }> = [
    { encoding: 'hex', fn: tryDecodeHex },
    { encoding: 'base64', fn: tryDecodeBase64 },
    { encoding: 'base32', fn: tryDecodeBase32 },
    { encoding: 'url', fn: tryDecodeUrl },
  ];

  for (const attempt of attempts) {
    const decoded = attempt.fn(trimmed);
    if (!decoded) continue;

    // Check one deeper layer if within MAX_DECODE_DEPTH
    if (depth < MAX_DECODE_DEPTH) {
      const nested = analyzeEncodedText(decoded, depth + 1);
      if (nested) {
        return {
          ...nested,
          encoding: attempt.encoding,
          originalPreview: nested.isSecretMaterial
            ? `${trimmed.slice(0, 32)}... [REDACTED ENCODED SECRET (${trimmed.length} chars)]`
            : trimmed.slice(0, 120),
          depth: nested.depth,
        };
      }
    }

    const redaction = redactSensitiveText(decoded);
    return {
      encoding: attempt.encoding,
      decodedText: redaction.redacted,
      isSecretMaterial: redaction.isSecret,
      secretType: redaction.secretType,
      redactedPreview: redaction.redacted,
      originalPreview: redaction.isSecret
        ? `${trimmed.slice(0, 32)}... [REDACTED ENCODED SECRET (${trimmed.length} chars)]`
        : trimmed.slice(0, 120),
      depth,
    };
  }

  return null;
}
