import fs from 'node:fs';
import path from 'node:path';
import type { Platform, TempManifest } from '../domain/types.js';

export function getManifestPath(tempRootDir: string, platform: Platform): string {
  return path.resolve(tempRootDir, platform, 'manifest.json');
}

export function writeManifestAtomic(tempRootDir: string, manifest: TempManifest): string {
  const manifestPath = getManifestPath(tempRootDir, manifest.platform);
  const dir = path.dirname(manifestPath);
  fs.mkdirSync(dir, { recursive: true });

  const tmpPath = `${manifestPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, manifestPath);
  return manifestPath;
}

export function readManifest(tempRootDir: string, platform: Platform): TempManifest | null {
  const manifestPath = getManifestPath(tempRootDir, platform);
  if (!fs.existsSync(manifestPath)) {
    return null;
  }

  const raw = fs.readFileSync(manifestPath, 'utf8');
  return JSON.parse(raw) as TempManifest;
}

export function removeFromManifest(
  tempRootDir: string,
  platform: Platform,
  tempFilename: string,
): boolean {
  const manifest = readManifest(tempRootDir, platform);
  if (!manifest) {
    return false;
  }

  const before = manifest.items.length;
  const filtered = manifest.items.filter((item) => !item.tempFilenames.includes(tempFilename));
  if (filtered.length === before) {
    return false;
  }

  writeManifestAtomic(tempRootDir, {
    ...manifest,
    generatedAt: new Date().toISOString(),
    items: filtered,
  });

  return true;
}
