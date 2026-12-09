import { execFile } from 'node:child_process';
import { config } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface ToolAvailabilityInfo {
  tool: string;
  binary: string;
  available: boolean;
  viaWsl?: boolean;
  version: string | null;
  checkedAt: string;
}

interface ToolProbeSpec {
  tool: string;
  binary: string;
  versionArgs: string[];
}

function binPath(configured: string, fallback: string): string {
  return configured && configured.length > 0 ? configured : fallback;
}

function getToolSpecs(): ToolProbeSpec[] {
  return [
    { tool: 'exiftool', binary: binPath(config.EXIFTOOL_PATH, 'exiftool'), versionArgs: ['-ver'] },
    { tool: 'file', binary: binPath(config.FILE_BIN_PATH, 'file'), versionArgs: ['--version'] },
    { tool: 'binwalk', binary: binPath(config.BINWALK_PATH, 'binwalk'), versionArgs: ['--help'] },
    { tool: 'strings', binary: binPath(config.STRINGS_PATH, 'strings'), versionArgs: ['--version'] },
    { tool: 'pngcheck', binary: binPath(config.PNGCHECK_PATH, 'pngcheck'), versionArgs: ['-h'] },
    { tool: 'zsteg', binary: binPath(config.ZSTEG_PATH, 'zsteg'), versionArgs: ['--version'] },
    { tool: 'steghide', binary: binPath(config.STEGHIDE_PATH, 'steghide'), versionArgs: ['--version'] },
    { tool: 'stegoveritas', binary: binPath(config.STEGOVERITAS_PATH, 'stegoveritas'), versionArgs: ['--help'] },
    { tool: 'foremost', binary: binPath(config.FOREMOST_PATH, 'foremost'), versionArgs: ['-V'] },
  ];
}

function probeWslBinary(spec: ToolProbeSpec): Promise<ToolAvailabilityInfo> {
  return new Promise((resolve) => {
    const distro = config.WSL_DISTRO;
    if (process.platform !== 'win32' || !distro) {
      resolve({
        tool: spec.tool,
        binary: spec.binary,
        available: false,
        version: null,
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    execFile(
      'wsl.exe',
      ['-d', distro, '--', 'which', spec.binary],
      { shell: false, windowsHide: true, timeout: 15_000, maxBuffer: 16_384 },
      (whichErr) => {
        if (whichErr) {
          resolve({
            tool: spec.tool,
            binary: spec.binary,
            available: false,
            version: null,
            checkedAt: new Date().toISOString(),
          });
          return;
        }

        execFile(
          'wsl.exe',
          ['-d', distro, '--', spec.binary, ...spec.versionArgs],
          { shell: false, windowsHide: true, timeout: 5000, maxBuffer: 65_536 },
          (_verErr, stdout, stderr) => {
            const firstLine =
              `${stdout ?? ''}\n${stderr ?? ''}`
                .split(/\r?\n/)
                .map((l) => l.trim())
                .find((l) => l.length > 0) ?? null;

            resolve({
              tool: spec.tool,
              binary: spec.binary,
              available: true,
              viaWsl: true,
              version: firstLine ? `${firstLine.slice(0, 70)} (WSL)` : 'WSL',
              checkedAt: new Date().toISOString(),
            });
          },
        );
      },
    );
  });
}

function probeBinary(spec: ToolProbeSpec): Promise<ToolAvailabilityInfo> {
  return new Promise((resolve) => {
    execFile(
      spec.binary,
      spec.versionArgs,
      { shell: false, windowsHide: true, timeout: 3000, maxBuffer: 65_536 },
      (err, stdout, stderr) => {
        const checkedAt = new Date().toISOString();
        if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') {
          void probeWslBinary(spec).then(resolve);
          return;
        }
        const firstLine = `${stdout ?? ''}\n${stderr ?? ''}`
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.length > 0) ?? null;

        resolve({
          tool: spec.tool,
          binary: spec.binary,
          available: true,
          version: firstLine ? firstLine.slice(0, 80) : null,
          checkedAt,
        });
      },
    );
  });
}

const registry = new Map<string, ToolAvailabilityInfo>();
let initialized = false;

export async function initToolRegistry(): Promise<ToolAvailabilityInfo[]> {
  const results = await Promise.all(getToolSpecs().map(probeBinary));
  registry.clear();
  for (const item of results) {
    registry.set(item.tool, item);
  }
  initialized = true;
  logger.info(
    {
      available: results.filter((r) => r.available).map((r) => r.tool),
      missing: results.filter((r) => !r.available).map((r) => r.tool),
    },
    'External forensic tool availability checked',
  );
  return results;
}

export function isToolRegistryInitialized(): boolean {
  return initialized;
}

export function getToolAvailability(tool: string): ToolAvailabilityInfo | undefined {
  return registry.get(tool);
}

export function getAllToolAvailability(): ToolAvailabilityInfo[] {
  return [...registry.values()];
}

export function setToolAvailabilityForTest(info: ToolAvailabilityInfo | null, reset = false): void {
  if (reset) {
    registry.clear();
    initialized = false;
    return;
  }
  if (info) {
    registry.set(info.tool, info);
    initialized = true;
  }
}
