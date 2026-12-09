import type { DetectedFormat } from '../types.js';
import type { ExternalToolSpec } from '../tools/runner.js';
import {
  buildBinwalkSpec,
  buildExiftoolSpec,
  buildFileSpec,
  buildForemostSpec,
  buildPngcheckSpec,
  buildSteghideSpec,
  buildStegoveritasSpec,
  buildStringsSpec,
  buildZstegSpec,
} from '../tools/externalTools.js';

export interface SelectedTools {
  nativeAnalyzers: string[];
  externalSpecs: ExternalToolSpec[];
}

export function selectTools(format: DetectedFormat, filePath: string): SelectedTools {
  const nativeAnalyzers = [
    'magic-bytes',
    'eof-trailing-data',
    'shannon-entropy',
    'region-entropy',
    'printable-strings',
    'embedded-signatures',
  ];

  const externalSpecs: ExternalToolSpec[] = [
    buildFileSpec(filePath),
    buildExiftoolSpec(filePath),
    buildStringsSpec(filePath),
    buildBinwalkSpec(filePath),
    buildForemostSpec(filePath),
    buildStegoveritasSpec(filePath),
  ];

  if (format === 'png') {
    nativeAnalyzers.push('png-chunks', 'png-crc');
    externalSpecs.push(buildPngcheckSpec(filePath), buildZstegSpec(filePath));
  } else if (format === 'jpeg') {
    nativeAnalyzers.push('jpeg-markers');
    externalSpecs.push(buildSteghideSpec(filePath));
  } else if (format === 'gif') {
    nativeAnalyzers.push('gif-structure');
  } else if (format === 'bmp') {
    externalSpecs.push(buildZstegSpec(filePath), buildSteghideSpec(filePath));
  }

  return { nativeAnalyzers, externalSpecs };
}
