export type ToolCategory = 'metadata' | 'hidden_data' | 'integrity' | 'embedded_files';
export type ToolRunStatus =
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'not_installed'
  | 'timeout'
  | 'cancelled';
export type DetectedFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'tiff' | 'unknown';

export interface IdentifiedFile {
  filePath: string;
  filename: string;
  sizeBytes: number;
  sha256: string;
  detectedType: DetectedFormat;
  mimeType: string;
}

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'informational';
export type FindingConfidence = 'confirmed' | 'high' | 'medium' | 'low';

export interface ToolResultItem {
  tool: string;
  category: ToolCategory;
  status: ToolRunStatus;
  summary: string | null;
  findings: string[];
  rawOutput: string | null;
  durationMs: number | null;
  severity?: FindingSeverity;
  confidence?: FindingConfidence;
  evidence?: string[];
  offsets?: number[];
  toolAvailable?: boolean;
  error?: string | null;
}

export interface StageUpdate {
  stage: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  detail?: string;
}

export interface ForensicRunOutput {
  detectedType: DetectedFormat;
  overallSummary: string;
  tools: ToolResultItem[];
}
