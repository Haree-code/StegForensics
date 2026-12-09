import fs from 'node:fs/promises';
import { identifyFile } from '../identifier/fileIdentifier.js';
import { selectTools } from '../selector/toolSelector.js';
import { analyzeMagicBytes } from '../analyzers/magicBytes.js';
import {
  analyzeEofTrailingData,
  analyzeGifStructure,
  analyzeJpegMarkers,
  analyzePngChunks,
  analyzePngCrc,
  findCanonicalEofOffset,
} from '../analyzers/imageStructure.js';
import { analyzeRegionEntropy, analyzeShannonEntropy } from '../analyzers/entropy.js';
import {
  analyzeEmbeddedSignatures,
  analyzePrintableStrings,
} from '../analyzers/stringsAndSignatures.js';
import { runExternalTool } from '../tools/runner.js';
import { aggregateResults, classifyToolResult } from '../aggregator/aggregator.js';
import type { ForensicRunOutput, StageUpdate, ToolResultItem } from '../types.js';

export interface OrchestratorOptions {
  filePath: string;
  originalFilename?: string;
  signal?: AbortSignal;
  onStage?: (update: StageUpdate) => Promise<void> | void;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('Analysis aborted');
    err.name = 'AbortError';
    throw err;
  }
}

export async function runForensicPipeline(options: OrchestratorOptions): Promise<ForensicRunOutput> {
  const { filePath, originalFilename, signal, onStage } = options;

  throwIfAborted(signal);
  await onStage?.({ stage: 'identification', status: 'running', detail: 'Inspecting file header and hash' });
  const identified = await identifyFile(filePath, originalFilename);
  await onStage?.({
    stage: 'identification',
    status: 'completed',
    detail: `Identified ${identified.detectedType.toUpperCase()} (${identified.sizeBytes} bytes)`,
  });

  throwIfAborted(signal);
  const { nativeAnalyzers, externalSpecs } = selectTools(identified.detectedType, filePath);

  await onStage?.({
    stage: 'native_analysis',
    status: 'running',
    detail: `Running ${nativeAnalyzers.length} native analyzers`,
  });

  const buf = await fs.readFile(filePath);
  const eofOffset = findCanonicalEofOffset(buf, identified.detectedType);
  const tools: ToolResultItem[] = [];

  for (const name of nativeAnalyzers) {
    throwIfAborted(signal);
    switch (name) {
      case 'magic-bytes':
        tools.push(analyzeMagicBytes(buf));
        break;
      case 'eof-trailing-data':
        tools.push(analyzeEofTrailingData(buf, identified.detectedType));
        break;
      case 'shannon-entropy':
        tools.push(analyzeShannonEntropy(buf, identified.detectedType));
        break;
      case 'region-entropy':
        tools.push(analyzeRegionEntropy(buf));
        break;
      case 'printable-strings':
        tools.push(analyzePrintableStrings(buf));
        break;
      case 'embedded-signatures':
        tools.push(analyzeEmbeddedSignatures(buf, { eofOffset }));
        break;
      case 'png-chunks':
        tools.push(analyzePngChunks(buf));
        break;
      case 'png-crc':
        tools.push(analyzePngCrc(buf));
        break;
      case 'jpeg-markers':
        tools.push(analyzeJpegMarkers(buf));
        break;
      case 'gif-structure':
        tools.push(analyzeGifStructure(buf));
        break;
    }
  }

  await onStage?.({
    stage: 'native_analysis',
    status: 'completed',
    detail: `Completed ${nativeAnalyzers.length} native analyzers`,
  });

  throwIfAborted(signal);
  await onStage?.({
    stage: 'external_tools',
    status: 'running',
    detail: `Running ${externalSpecs.length} external forensic tool(s)`,
  });

  for (const spec of externalSpecs) {
    throwIfAborted(signal);
    const result = await runExternalTool(spec, signal);
    tools.push(result);
  }

  await onStage?.({
    stage: 'external_tools',
    status: 'completed',
    detail: `Finished external tool checks`,
  });

  throwIfAborted(signal);
  await onStage?.({ stage: 'aggregation', status: 'running', detail: 'Aggregating forensic findings' });
  const classifiedTools = tools.map(classifyToolResult);
  const overallSummary = aggregateResults(identified.detectedType, classifiedTools);
  await onStage?.({ stage: 'aggregation', status: 'completed', detail: 'Analysis complete' });

  return {
    detectedType: identified.detectedType,
    overallSummary,
    tools: classifiedTools,
  };
}
