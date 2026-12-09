import { execFile } from 'node:child_process';
import { config } from '../../config/env.js';
import type { ToolCategory, ToolResultItem, ToolRunStatus } from '../types.js';
import { getToolAvailability } from './toolRegistry.js';

export interface ExternalToolSpec {
  tool: string;
  binary: string;
  category: ToolCategory;
  args: string[];
  parseFindings?: (stdout: string, stderr: string) => string[];
  interpretNonZeroExit?: (
    code: number,
    stdout: string,
    stderr: string,
  ) => { status: ToolRunStatus; summary: string; findings: string[] };
}

export interface RunExternalToolOptions {
  timeoutMs?: number;
  maxOutputBytes?: number;
}

export function truncateToolOutput(text: string, maxBytes = config.TOOL_MAX_OUTPUT_BYTES): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  return Buffer.from(text, 'utf8').subarray(0, maxBytes).toString('utf8') + '\n... [output truncated]';
}

function toWslPath(arg: string): string {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(arg);
  if (!match) return arg;
  const drive = match[1].toLowerCase();
  const rest = match[2].replace(/\\/g, '/');
  return `/mnt/${drive}/${rest}`;
}

export function runExternalTool(
  spec: ExternalToolSpec,
  signal?: AbortSignal,
  options: RunExternalToolOptions = {},
): Promise<ToolResultItem> {
  const start = Date.now();

  if (signal?.aborted) {
    return Promise.resolve({
      tool: spec.tool,
      category: spec.category,
      status: 'cancelled',
      summary: 'Cancelled before execution',
      findings: [],
      rawOutput: null,
      durationMs: 0,
    });
  }

  const cached = getToolAvailability(spec.tool);
  if (cached && !cached.available) {
    return Promise.resolve({
      tool: spec.tool,
      category: spec.category,
      status: 'not_installed',
      summary: 'Required forensic tool is unavailable',
      findings: [],
      rawOutput: null,
      durationMs: 0,
    });
  }

  const timeoutMs = options.timeoutMs ?? config.TOOL_TIMEOUT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? config.TOOL_MAX_OUTPUT_BYTES;

  const internalAc = new AbortController();
  let timedOut = false;
  let callerCancelled = false;

  const onCallerAbort = () => {
    callerCancelled = true;
    internalAc.abort();
  };
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    internalAc.abort();
  }, timeoutMs);

  const useWsl = Boolean(cached?.viaWsl && config.WSL_DISTRO);
  const execBinary = useWsl ? 'wsl.exe' : spec.binary;
  const execArgs = useWsl
    ? ['-d', config.WSL_DISTRO, '--', spec.binary, ...spec.args.map(toWslPath)]
    : spec.args;

  return new Promise((resolve) => {
    execFile(
      execBinary,
      execArgs,
      {
        shell: false,
        windowsHide: true,
        maxBuffer: maxOutputBytes,
        signal: internalAc.signal,
      },
      (err, stdout, stderr) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCallerAbort);

        const durationMs = Date.now() - start;
        const outStr = typeof stdout === 'string' ? stdout : '';
        const errStr = typeof stderr === 'string' ? stderr : '';
        const combined = [outStr.trim(), errStr.trim()].filter(Boolean).join('\n');

        if (err) {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === 'ENOENT') {
            resolve({
              tool: spec.tool,
              category: spec.category,
              status: 'not_installed',
              summary: 'Required forensic tool is unavailable',
              findings: [],
              rawOutput: null,
              durationMs,
            });
            return;
          }

          if (timedOut) {
            resolve({
              tool: spec.tool,
              category: spec.category,
              status: 'timeout',
              summary: `${spec.tool} timed out after ${timeoutMs}ms`,
              findings: [],
              rawOutput: combined ? truncateToolOutput(combined, maxOutputBytes) : null,
              durationMs,
            });
            return;
          }

          if (callerCancelled || err.name === 'AbortError') {
            resolve({
              tool: spec.tool,
              category: spec.category,
              status: 'cancelled',
              summary: 'Terminated due to job cancellation',
              findings: [],
              rawOutput: combined ? truncateToolOutput(combined, maxOutputBytes) : null,
              durationMs,
            });
            return;
          }

          const exitCode = typeof err.code === 'number' ? err.code : 1;
          if (spec.interpretNonZeroExit) {
            const interpreted = spec.interpretNonZeroExit(exitCode, outStr, errStr);
            resolve({
              tool: spec.tool,
              category: spec.category,
              status: interpreted.status,
              summary: interpreted.summary,
              findings: interpreted.findings,
              rawOutput: combined ? truncateToolOutput(combined, maxOutputBytes) : null,
              durationMs,
            });
            return;
          }

          if (combined.length > 0) {
            const findings = spec.parseFindings ? spec.parseFindings(outStr, errStr) : [];
            resolve({
              tool: spec.tool,
              category: spec.category,
              status: 'completed',
              summary: `${spec.tool} exited with code ${exitCode}`,
              findings,
              rawOutput: truncateToolOutput(combined, maxOutputBytes),
              durationMs,
            });
            return;
          }

          resolve({
            tool: spec.tool,
            category: spec.category,
            status: 'failed',
            summary: `${spec.tool} failed to execute`,
            findings: [],
            rawOutput: null,
            durationMs,
          });
          return;
        }

        const findings = spec.parseFindings ? spec.parseFindings(outStr, errStr) : [];
        resolve({
          tool: spec.tool,
          category: spec.category,
          status: 'completed',
          summary:
            findings.length > 0
              ? `${spec.tool} reported ${findings.length} item(s)`
              : `${spec.tool} completed`,
          findings,
          rawOutput: combined ? truncateToolOutput(combined, maxOutputBytes) : null,
          durationMs,
        });
      },
    );
  });
}
