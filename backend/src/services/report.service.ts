import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { redactSensitiveText } from '../forensic/analyzers/encodedContent.js';
import {
  analysisRepository,
  type AnalysisDetail,
  type AnalysisResultsResponse,
  type ToolResultRecord,
} from '../repositories/analysis.repository.js';
import { fileRepository, type FileRecord } from '../repositories/file.repository.js';
import { notFoundError } from '../utils/errors.js';

const PAGE_WIDTH = 595.28; // A4 width in pt
const PAGE_HEIGHT = 841.89; // A4 height in pt
const MARGIN_X = 48;
const MARGIN_TOP = 62;
const MARGIN_BOTTOM = 58;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const MAX_Y = PAGE_HEIGHT - MARGIN_BOTTOM;

const PALETTE = {
  navy: '#0F172A',
  slate: '#334155',
  muted: '#64748B',
  accent: '#1D4ED8',
  accentSoft: '#EFF6FF',
  border: '#CBD5E1',
  rowAlt: '#F8FAFC',
  white: '#FFFFFF',
  success: '#15803D',
  warning: '#B45309',
  danger: '#B91C1C',
  neutral: '#475569',
} as const;

interface EnrichedReportContext {
  reportId: string;
  generatedAt: string;
  results: AnalysisResultsResponse;
  detail: AnalysisDetail | null;
  file: FileRecord | null;
  thumbnailBuffer: Buffer | null;
}

function sanitizeText(input: string | null | undefined, maxLen = 4000): string {
  if (!input) return '';
  const stripped = [...input]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f);
    })
    .join('');
  const redacted = redactSensitiveText(stripped);
  const value = redacted.isSecret ? redacted.redacted : stripped;
  return value.length > maxLen ? `${value.slice(0, maxLen)}... [truncated]` : value;
}

function formatBytes(bytes: number | undefined | null): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return 'Not available';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(2)} ${units[idx]} (${bytes.toLocaleString('en-US')} bytes)`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return sanitizeText(iso, 64);
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function formatToolStatusLabel(tool: ToolResultRecord): string {
  if (tool.status === 'not_installed') return 'Not Installed';
  if (tool.status === 'failed' || tool.status === 'timeout') return 'Failed';
  if (tool.status === 'skipped' || tool.status === 'cancelled') return 'Not Applicable';
  if (
    tool.severity === 'critical' ||
    tool.severity === 'high' ||
    tool.severity === 'medium'
  ) {
    return 'Suspicious';
  }
  return 'Completed';
}

function statusColor(label: string): string {
  if (label === 'Completed') return PALETTE.success;
  if (label === 'Suspicious') return PALETTE.warning;
  if (label === 'Failed') return PALETTE.danger;
  return PALETTE.neutral;
}

function describeTool(toolName: string): string {
  const descriptions: Record<string, string> = {
    'native:magic-bytes': 'Verifies file header magic bytes against known image signatures.',
    'native:jpeg-markers': 'Parses JPEG SOI/APP/DQT/SOF/COM/SOS/EOI markers and decodes encoded comments.',
    'native:png-chunks': 'Inspects PNG chunk ordering, IHDR dimensions, textual chunks, and LSB indicators.',
    'native:png-crc': 'Validates IEEE 802.3 CRC-32 checksums for every PNG chunk.',
    'native:gif-structure': 'Inspects GIF87a/89a header, color tables, and extension blocks.',
    'native:eof-trailing-data': 'Detects appended bytes after canonical EOF markers and scans trailing payloads.',
    'native:shannon-entropy': 'Measures global Shannon entropy (0–8 bits/byte) against format expectations.',
    'native:region-entropy': 'Computes block-level entropy distribution across the file.',
    'native:printable-strings': 'Extracts ASCII and UTF-16 strings and flags URLs, commands, and redacted secrets.',
    'native:embedded-signatures': 'Scans for embedded file headers (ZIP, PDF, PE, ELF, TAR, etc.) with verification.',
    exiftool: 'Extracts structured EXIF, IPTC, XMP, and file-format metadata.',
    file: 'Performs libmagic-based file type and container identification.',
    strings: 'Extracts printable character sequences from binary data.',
    binwalk: 'Scans for embedded file signatures and compressed archives.',
    foremost: 'Checks for recoverable embedded file headers.',
    pngcheck: 'Verifies PNG chunk structure and zlib compression integrity.',
    zsteg: 'Probes PNG/BMP LSB and ancillary steganography channels.',
    steghide: 'Checks JPEG/BMP containers for unencrypted embedded steghide payloads.',
    stegoveritas: 'Runs multi-layer metadata and trailing-data steganography checks.',
  };
  return descriptions[toolName] ?? 'Executes specialized forensic inspection on the evidence file.';
}

async function loadOptionalThumbnail(file: FileRecord | null): Promise<Buffer | null> {
  if (!file || (file.detectedType !== 'png' && file.detectedType !== 'jpeg')) {
    return null;
  }
  try {
    const buf = await fs.readFile(file.storagePath);
    if (buf.length === 0 || buf.length > 5 * 1024 * 1024) return null;
    return buf;
  } catch {
    return null;
  }
}

function buildPdfBuffer(ctx: EnrichedReportContext): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: MARGIN_TOP, bottom: MARGIN_BOTTOM, left: MARGIN_X, right: MARGIN_X },
      bufferPages: true,
      info: {
        Title: `Digital Forensic Image Analysis Report — ${sanitizeText(ctx.results.filename, 120)}`,
        Author: 'StegoForensics Platform',
        Subject: `Forensic Analysis ${ctx.results.analysisId}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const ensureSpace = (neededHeight: number): void => {
      if (doc.y + neededHeight > MAX_Y) {
        doc.addPage();
      }
    };

    const drawSectionHeading = (title: string): void => {
      ensureSpace(44);
      doc.moveDown(0.3);
      const y = doc.y;
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor(PALETTE.navy)
        .text(title, MARGIN_X, y, { width: CONTENT_WIDTH });
      const lineY = doc.y + 3;
      doc
        .strokeColor(PALETTE.accent)
        .lineWidth(1.2)
        .moveTo(MARGIN_X, lineY)
        .lineTo(MARGIN_X + CONTENT_WIDTH, lineY)
        .stroke();
      doc.y = lineY + 10;
    };

    const drawTable = (
      columns: Array<{ header: string; width: number }>,
      rows: string[][],
    ): void => {
      const padX = 7;
      const padY = 6;
      const headerHeight = 24;

      const drawHeaderRow = () => {
        ensureSpace(headerHeight + 20);
        const startY = doc.y;
        doc.rect(MARGIN_X, startY, CONTENT_WIDTH, headerHeight).fill(PALETTE.navy);
        let x = MARGIN_X;
        for (const col of columns) {
          doc
            .font('Helvetica-Bold')
            .fontSize(8.5)
            .fillColor(PALETTE.white)
            .text(col.header, x + padX, startY + 7, {
              width: col.width - padX * 2,
              lineBreak: false,
            });
          x += col.width;
        }
        doc.y = startY + headerHeight;
      };

      drawHeaderRow();

      rows.forEach((row, rowIdx) => {
        doc.font('Helvetica').fontSize(8.5);
        const heights = columns.map((col, colIdx) =>
          doc.heightOfString(row[colIdx] ?? '—', { width: col.width - padX * 2 }),
        );
        const rowHeight = Math.max(20, Math.max(...heights) + padY * 2);

        if (doc.y + rowHeight > MAX_Y) {
          doc.addPage();
          drawHeaderRow();
        }

        const rowY = doc.y;
        const bg = rowIdx % 2 === 1 ? PALETTE.rowAlt : PALETTE.white;
        doc.rect(MARGIN_X, rowY, CONTENT_WIDTH, rowHeight).fill(bg);
        doc
          .strokeColor(PALETTE.border)
          .lineWidth(0.5)
          .rect(MARGIN_X, rowY, CONTENT_WIDTH, rowHeight)
          .stroke();

        let x = MARGIN_X;
        columns.forEach((col, colIdx) => {
          doc
            .font(colIdx === 0 ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(8.5)
            .fillColor(PALETTE.slate)
            .text(row[colIdx] ?? '—', x + padX, rowY + padY, {
              width: col.width - padX * 2,
            });
          x += col.width;
        });
        doc.y = rowY + rowHeight;
      });

      doc.moveDown(0.7);
    };

    // ========================
    // A. COVER PAGE
    // ========================
    doc.rect(MARGIN_X, MARGIN_TOP, CONTENT_WIDTH, 74).fill(PALETTE.navy);
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#93C5FD')
      .text('STEGOFORENSICS', MARGIN_X + 18, MARGIN_TOP + 14);
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor(PALETTE.white)
      .text('Digital Forensic Image Analysis Report', MARGIN_X + 18, MARGIN_TOP + 32, {
        width: CONTENT_WIDTH - 36,
      });

    // Classification badge
    doc.rect(MARGIN_X, MARGIN_TOP + 88, 120, 22).fill('#FEE2E2');
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(PALETTE.danger)
      .text('CONFIDENTIAL', MARGIN_X, MARGIN_TOP + 95, { width: 120, align: 'center' });

    doc.y = MARGIN_TOP + 126;
    drawTable(
      [
        { header: 'Report Metadata', width: 170 },
        { header: 'Value', width: CONTENT_WIDTH - 170 },
      ],
      [
        ['Report ID', ctx.reportId],
        ['Analysis ID', ctx.results.analysisId],
        ['Evidence File', sanitizeText(ctx.results.filename, 180)],
        ['Analysis Status', ctx.results.status],
        ['Generated At', formatDate(ctx.generatedAt)],
        ['Classification', 'Confidential'],
      ],
    );

    if (ctx.thumbnailBuffer) {
      const thumbBoxY = doc.y + 4;
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(PALETTE.navy)
        .text('Evidence Preview Thumbnail', MARGIN_X, thumbBoxY);
      const imgY = doc.y + 6;
      doc
        .rect(MARGIN_X, imgY, 190, 145)
        .fillColor(PALETTE.rowAlt)
        .fillAndStroke(PALETTE.rowAlt, PALETTE.border);
      try {
        doc.image(ctx.thumbnailBuffer, MARGIN_X + 5, imgY + 5, {
          fit: [180, 135],
          align: 'center',
          valign: 'center',
        });
      } catch {
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor(PALETTE.muted)
          .text('Thumbnail could not be rendered safely.', MARGIN_X + 12, imgY + 64, { width: 166 });
      }
      doc.y = imgY + 158;
    }

    const coverSummary =
      sanitizeText(ctx.results.overallSummary) ||
      'This report documents the automated digital forensic and steganography analysis performed by StegoForensics on the submitted image evidence.';
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(PALETTE.navy)
      .text('Report Summary', MARGIN_X, doc.y + 4);
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor(PALETTE.slate)
      .text(coverSummary, MARGIN_X, doc.y + 4, { width: CONTENT_WIDTH, lineGap: 2 });

    // ========================
    // B. EXECUTIVE SUMMARY
    // ========================
    doc.addPage();
    drawSectionHeading('1. Executive Summary');

    const detectedFormat = ctx.file?.detectedType ?? ctx.detail?.fileType ?? 'Unknown';
    const fileSize = ctx.file?.sizeBytes ?? ctx.detail?.fileSizeBytes ?? null;
    const criticalTools = ctx.results.tools.filter((t) => t.severity === 'critical');
    const highTools = ctx.results.tools.filter((t) => t.severity === 'high');
    const mediumTools = ctx.results.tools.filter((t) => t.severity === 'medium');

    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor(PALETTE.slate)
      .text(
        `Purpose: This examination evaluates "${sanitizeText(ctx.results.filename, 140)}" (${detectedFormat.toUpperCase()}, ${formatBytes(fileSize)}) for structural anomalies, metadata artifacts, encoded payloads, embedded files, and potential steganographic indicators. Current analysis status: ${ctx.results.status}.`,
        { width: CONTENT_WIDTH, lineGap: 2 },
      );
    doc.moveDown(0.5);

    if (ctx.results.overallSummary) {
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor(PALETTE.navy)
        .text('Overall Findings Summary:', { width: CONTENT_WIDTH });
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(PALETTE.slate)
        .text(sanitizeText(ctx.results.overallSummary), { width: CONTENT_WIDTH, lineGap: 2 });
      doc.moveDown(0.5);
    }

    const observations: string[] = [];
    if (criticalTools.length > 0) {
      observations.push(
        `Critical security material was detected and redacted in ${criticalTools.map((t) => t.tool).join(', ')}.`,
      );
    }
    if (highTools.length > 0) {
      observations.push(
        `High-severity embedded or trailing artifacts were flagged by ${highTools.map((t) => t.tool).join(', ')}.`,
      );
    }
    if (mediumTools.length > 0) {
      observations.push(
        `Suspicious structural, encoding, or trailing-data indicators were observed by ${mediumTools.map((t) => t.tool).join(', ')}.`,
      );
    }
    if (observations.length === 0) {
      observations.push(
        'No high-confidence steganographic or embedded-file indicators were flagged by completed analyzers. This does not prove the absence of hidden data.',
      );
    }

    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(PALETTE.navy)
      .text('Key Security Observations:', { width: CONTENT_WIDTH });
    for (const obs of observations) {
      doc
        .font('Helvetica')
        .fontSize(9.2)
        .fillColor(PALETTE.slate)
        .text(`• ${obs}`, { width: CONTENT_WIDTH, indent: 8, lineGap: 1.5 });
    }
    doc.moveDown(0.6);

    // ========================
    // C. EVIDENCE INFORMATION
    // ========================
    drawSectionHeading('2. Evidence Information');
    const ext = path.extname(ctx.results.filename) || 'None';
    drawTable(
      [
        { header: 'Evidence Attribute', width: 165 },
        { header: 'Recorded Value', width: CONTENT_WIDTH - 165 },
      ],
      [
        ['Evidence ID', ctx.file?.id ?? ctx.detail?.fileId ?? 'Not recorded'],
        ['Original File Name', sanitizeText(ctx.results.filename, 255)],
        ['MIME Type', ctx.file?.mimeType ?? 'Not recorded'],
        ['File Extension', ext],
        ['File Size', formatBytes(fileSize)],
        ['SHA-256 Hash', ctx.file?.sha256 ?? 'Not available (file record expired or omitted)'],
        ['Upload Date & Time', formatDate(ctx.file?.createdAt)],
        ['Analysis Date & Time', formatDate(ctx.detail?.createdAt ?? ctx.results.completedAt)],
        ['Completed Date & Time', formatDate(ctx.results.completedAt)],
      ],
    );

    // ========================
    // D. ANALYSIS METHODOLOGY
    // ========================
    drawSectionHeading('3. Analysis Methodology');
    const toolNames = new Set(ctx.results.tools.map((t) => t.tool));
    const executedMethods: Array<[string, string[]]> = [
      ['Metadata Analysis', ['exiftool', 'native:jpeg-markers', 'native:png-chunks', 'native:gif-structure']],
      ['File Signature and Integrity Analysis', ['native:magic-bytes', 'file', 'native:png-crc', 'pngcheck']],
      ['JPEG / PNG / GIF Structure Analysis', ['native:jpeg-markers', 'native:png-chunks', 'native:gif-structure']],
      ['Hidden Data Detection', ['native:eof-trailing-data', 'steghide', 'zsteg', 'stegoveritas']],
      ['Entropy Analysis', ['native:shannon-entropy', 'native:region-entropy']],
      ['Encoded Content Detection', ['native:jpeg-markers', 'native:png-chunks', 'native:printable-strings', 'exiftool']],
      ['Embedded File Detection', ['native:embedded-signatures', 'binwalk', 'foremost']],
      ['External Tool Analysis', ['exiftool', 'file', 'strings', 'binwalk', 'foremost', 'pngcheck', 'zsteg', 'steghide', 'stegoveritas']],
    ];

    const relevantMethods = executedMethods
      .map(([name, candidates]) => ({
        name,
        matched: candidates.filter((c) => toolNames.has(c)),
      }))
      .filter((m) => m.matched.length > 0);

    if (relevantMethods.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(PALETTE.muted)
        .text('No analyzer execution records were available to document methodology.', { width: CONTENT_WIDTH });
      doc.moveDown(0.5);
    } else {
      for (const m of relevantMethods) {
        ensureSpace(24);
        doc
          .font('Helvetica-Bold')
          .fontSize(9.2)
          .fillColor(PALETTE.navy)
          .text(`• ${m.name}: `, { continued: true, width: CONTENT_WIDTH })
          .font('Helvetica')
          .fillColor(PALETTE.slate)
          .text(m.matched.join(', '));
      }
      doc.moveDown(0.6);
    }

    // ========================
    // E. DETAILED FORENSIC FINDINGS
    // ========================
    drawSectionHeading('4. Detailed Forensic Findings');
    if (ctx.results.tools.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(PALETTE.muted)
        .text('No analyzer or tool results were recorded for this analysis.', { width: CONTENT_WIDTH });
      doc.moveDown(0.5);
    } else {
      for (const tool of ctx.results.tools) {
        const label = formatToolStatusLabel(tool);
        const col = statusColor(label);
        ensureSpace(88);

        const boxY = doc.y;
        doc.rect(MARGIN_X, boxY, CONTENT_WIDTH, 22).fill(PALETTE.rowAlt);
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor(PALETTE.navy)
          .text(tool.tool, MARGIN_X + 8, boxY + 6, { width: 290, lineBreak: false });
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(col)
          .text(label.toUpperCase(), MARGIN_X + CONTENT_WIDTH - 130, boxY + 7, {
            width: 122,
            align: 'right',
            lineBreak: false,
          });
        doc.y = boxY + 26;

        const metaLine = [
          `Category: ${tool.category}`,
          `Duration: ${typeof tool.durationMs === 'number' ? `${tool.durationMs} ms` : 'N/A'}`,
          tool.severity ? `Severity: ${tool.severity.toUpperCase()}` : null,
          tool.confidence ? `Confidence: ${tool.confidence}` : null,
        ]
          .filter(Boolean)
          .join('  |  ');

        doc.font('Helvetica').fontSize(8.2).fillColor(PALETTE.muted).text(metaLine, MARGIN_X + 4, doc.y, {
          width: CONTENT_WIDTH - 8,
        });
        doc.font('Helvetica').fontSize(8.8).fillColor(PALETTE.slate).text(describeTool(tool.tool), {
          width: CONTENT_WIDTH - 8,
        });

        if (tool.summary) {
          doc
            .font('Helvetica-Bold')
            .fontSize(8.8)
            .fillColor(PALETTE.navy)
            .text('Summary: ', { continued: true, width: CONTENT_WIDTH - 8 })
            .font('Helvetica')
            .fillColor(PALETTE.slate)
            .text(sanitizeText(tool.summary, 600));
        }

        if (tool.offsets && tool.offsets.length > 0) {
          doc
            .font('Helvetica')
            .fontSize(8.5)
            .fillColor(PALETTE.muted)
            .text(`Evidence Offsets (bytes): ${tool.offsets.join(', ')}`, { width: CONTENT_WIDTH - 8 });
        }

        if (tool.findings.length > 0) {
          doc.font('Helvetica-Bold').fontSize(8.8).fillColor(PALETTE.navy).text('Findings:');
          for (const f of tool.findings.slice(0, 25)) {
            ensureSpace(22);
            doc
              .font('Helvetica')
              .fontSize(8.5)
              .fillColor(PALETTE.slate)
              .text(`  • ${sanitizeText(f, 800)}`, { width: CONTENT_WIDTH - 12 });
          }
          if (tool.findings.length > 25) {
            doc
              .font('Helvetica-Oblique')
              .fontSize(8.2)
              .fillColor(PALETTE.muted)
              .text(`  ... ${tool.findings.length - 25} additional finding(s) omitted for brevity.`, {
                width: CONTENT_WIDTH - 12,
              });
          }
        }

        if (tool.status === 'not_installed') {
          doc
            .font('Helvetica-Oblique')
            .fontSize(8.5)
            .fillColor(PALETTE.neutral)
            .text('Limitation: External tool binary is not installed in the execution environment.', {
              width: CONTENT_WIDTH - 8,
            });
        } else if (tool.status === 'failed' || tool.status === 'timeout') {
          doc
            .font('Helvetica-Oblique')
            .fontSize(8.5)
            .fillColor(PALETTE.danger)
            .text(`Limitation / Error: ${sanitizeText(tool.error ?? tool.summary ?? 'Execution failed', 300)}`, {
              width: CONTENT_WIDTH - 8,
            });
        }

        doc.moveDown(0.5);
      }
    }

    // ========================
    // F. RISK AND FINDINGS SUMMARY
    // ========================
    drawSectionHeading('5. Risk and Findings Summary');
    const totalAnalyzers = ctx.results.tools.length;
    const successfulCount = ctx.results.tools.filter((t) => t.status === 'completed').length;
    const failedCount = ctx.results.tools.filter(
      (t) => t.status === 'failed' || t.status === 'timeout',
    ).length;
    const unavailableCount = ctx.results.tools.filter((t) => t.status === 'not_installed').length;
    const confirmedCount = ctx.results.tools.filter((t) => t.confidence === 'confirmed' && t.findings.length > 0).length;
    const suspiciousCount = ctx.results.tools.filter(
      (t) => t.severity === 'critical' || t.severity === 'high' || t.severity === 'medium',
    ).length;
    const infoCount = ctx.results.tools.filter(
      (t) => t.severity === 'informational' || t.severity === 'low' || !t.severity,
    ).length;

    drawTable(
      [
        { header: 'Metric', width: 280 },
        { header: 'Count', width: CONTENT_WIDTH - 280 },
      ],
      [
        ['Total Analyzers Evaluated', String(totalAnalyzers)],
        ['Successful Analyzers', String(successfulCount)],
        ['Failed / Timed-Out Analyzers', String(failedCount)],
        ['Unavailable External Tools (Not Installed)', String(unavailableCount)],
        ['Tools with Confirmed Findings', String(confirmedCount)],
        ['Tools with Critical / High / Medium Observations', String(suspiciousCount)],
        ['Informational / Low / Limitation Entries', String(infoCount)],
      ],
    );

    // ========================
    // G. CONCLUSION
    // ========================
    drawSectionHeading('6. Conclusion');
    const conclusionParts: string[] = [];
    if (criticalTools.length > 0 || highTools.length > 0) {
      conclusionParts.push(
        `Confirmed / High-Severity Evidence: Automated inspection identified significant security or structural artifacts in ${[...criticalTools, ...highTools].map((t) => t.tool).join(', ')}. Sensitive material has been redacted in this document.`,
      );
    } else {
      conclusionParts.push(
        'Confirmed Evidence: No critical private-key or verified executable payloads were confirmed by the executed analyzers.',
      );
    }

    if (mediumTools.length > 0) {
      conclusionParts.push(
        `Suspicious Indicators: ${mediumTools.map((t) => t.tool).join(', ')} reported anomalies (such as trailing bytes, CRC errors, or encoded metadata) that warrant manual review.`,
      );
    } else {
      conclusionParts.push('Suspicious Indicators: No medium-severity structural or encoding anomalies were flagged.');
    }

    if (unavailableCount > 0 || failedCount > 0) {
      conclusionParts.push(
        `Inconclusive Results & Limitations: ${unavailableCount} tool(s) were not installed and ${failedCount} failed/timed out. Coverage for those checks is incomplete; absence of findings does not prove the image is free of hidden data.`,
      );
    } else {
      conclusionParts.push(
        'Analysis Limitations: Automated steganography detection cannot guarantee the absence of encrypted or custom-encoded payloads when no passphrase or key is available.',
      );
    }

    for (const p of conclusionParts) {
      ensureSpace(30);
      doc
        .font('Helvetica')
        .fontSize(9.2)
        .fillColor(PALETTE.slate)
        .text(p, { width: CONTENT_WIDTH, lineGap: 2 });
      doc.moveDown(0.35);
    }

    // ========================
    // H. APPENDIX
    // ========================
    drawSectionHeading('7. Appendix — Technical Execution Details');
    if (ctx.results.tools.length > 0) {
      drawTable(
        [
          { header: 'Analyzer / Tool', width: 135 },
          { header: 'Category', width: 85 },
          { header: 'Status', width: 80 },
          { header: 'Severity', width: 75 },
          { header: 'Duration', width: 55 },
          { header: 'Offsets', width: CONTENT_WIDTH - 430 },
        ],
        ctx.results.tools.map((t) => [
          t.tool,
          t.category,
          formatToolStatusLabel(t),
          (t.severity ?? 'informational').toUpperCase(),
          typeof t.durationMs === 'number' ? `${t.durationMs}ms` : 'N/A',
          t.offsets && t.offsets.length > 0 ? t.offsets.slice(0, 6).join(', ') : '—',
        ]),
      );
    }

    doc
      .font('Helvetica-Oblique')
      .fontSize(8.2)
      .fillColor(PALETTE.muted)
      .text(
        'Security Note: All extracted strings, comments, and metadata fields in this report are treated as untrusted data, and detected private keys or credential patterns are redacted.',
        { width: CONTENT_WIDTH },
      );

    // ========================
    // RUNNING HEADERS & FOOTERS
    // ========================
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    for (let i = range.start; i < range.start + totalPages; i++) {
      doc.switchToPage(i);
      const savedTop = doc.page.margins.top;
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.top = 0;
      doc.page.margins.bottom = 0;

      if (i > 0) {
        doc
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .fillColor(PALETTE.muted)
          .text('STEGOFORENSICS — DIGITAL FORENSIC ANALYSIS REPORT', MARGIN_X, 24, {
            width: 300,
            lineBreak: false,
          });
        doc
          .font('Helvetica')
          .fontSize(7.5)
          .fillColor(PALETTE.muted)
          .text(`Report ID: ${ctx.reportId}`, MARGIN_X + 300, 24, {
            width: CONTENT_WIDTH - 300,
            align: 'right',
            lineBreak: false,
          });
        doc
          .strokeColor(PALETTE.border)
          .lineWidth(0.5)
          .moveTo(MARGIN_X, 38)
          .lineTo(MARGIN_X + CONTENT_WIDTH, 38)
          .stroke();
      }

      const footerLineY = PAGE_HEIGHT - 40;
      doc
        .strokeColor(PALETTE.border)
        .lineWidth(0.5)
        .moveTo(MARGIN_X, footerLineY)
        .lineTo(MARGIN_X + CONTENT_WIDTH, footerLineY)
        .stroke();
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(PALETTE.muted)
        .text(`Confidential  |  Report ${ctx.reportId}`, MARGIN_X, footerLineY + 8, {
          width: 300,
          lineBreak: false,
        });
      doc
        .font('Helvetica')
        .fontSize(7.5)
        .fillColor(PALETTE.muted)
        .text(`Page ${i + 1} of ${totalPages}`, MARGIN_X + 300, footerLineY + 8, {
          width: CONTENT_WIDTH - 300,
          align: 'right',
          lineBreak: false,
        });

      doc.page.margins.top = savedTop;
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}

export const reportService = {
  async generateAnalysisReport(
    analysisId: string,
    userId: string,
    format: 'pdf' | 'json',
  ): Promise<{ contentType: string; filename: string; body: Buffer | string }> {
    const results = await analysisRepository.getResultsForUser(analysisId, userId);
    if (!results) {
      throw notFoundError('Analysis not found');
    }

    const filename = `analysis-${analysisId}-report.${format}`;
    if (format === 'json') {
      return {
        contentType: 'application/json; charset=utf-8',
        filename,
        body: JSON.stringify(results, null, 2),
      };
    }

    let detail: AnalysisDetail | null = null;
    let file: FileRecord | null = null;
    try {
      detail = await analysisRepository.findByIdForUser(analysisId, userId);
      if (detail?.fileId) {
        file = await fileRepository.findByIdForUser(detail.fileId, userId);
      }
    } catch {
      // Optional enrichment: continue cleanly if file record is unavailable or mocked
    }

    const thumbnailBuffer = await loadOptionalThumbnail(file);
    const reportId = `RPT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const pdf = await buildPdfBuffer({
      reportId,
      generatedAt: new Date().toISOString(),
      results,
      detail,
      file,
      thumbnailBuffer,
    });

    return {
      contentType: 'application/pdf',
      filename,
      body: pdf,
    };
  },
};
