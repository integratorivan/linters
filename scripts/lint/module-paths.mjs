import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));

export function projectPath(filename) {
  return path.relative(root, filename).split(path.sep).join('/');
}

export function importTarget(filename, source) {
  if (source.startsWith('@/')) return path.resolve(root, 'apps/web', source.slice(2));
  if (source.startsWith('.') || path.isAbsolute(source))
    return path.resolve(path.dirname(filename), source);
}

export function modulePath(filename) {
  return filename.replace(/\.[cm]?[jt]sx?$/, '').replace(/\/index$/, '');
}
