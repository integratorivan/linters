import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const sourceRoots = ['apps', 'packages', 'scripts', 'deploy'];
const rootFiles = [
  'package.json',
  'package-lock.json',
  'knip.config.mjs',
  '.jscpd.json',
  '.oxlintrc.json',
];
const sourceExtensions = /\.(?:[cm]?[jt]s|[jt]sx|astro|css|html|json|mdx|sh)$/;
const excludedFolders = new Set([
  '__generated__',
  'build',
  'coverage',
  'dist',
  'generated',
  'node_modules',
  'worktrees',
]);

export function isWithin(parent, child) {
  const relative = path.relative(parent, child);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}

function isSourceFile(file) {
  const segments = file.toLowerCase().split('/');
  if (rootFiles.includes(file)) return true;
  if (!sourceRoots.includes(segments[0]) || !sourceExtensions.test(file)) return false;
  return segments.every((segment) => !segment.startsWith('.') && !excludedFolders.has(segment));
}

function copySource(root, destination, file, digest) {
  const source = path.join(root, file);
  if (!existsSync(source) || !lstatSync(source).isFile()) return;
  if (path.relative(source, realpathSync(source)) !== '') return;

  const target = path.join(destination, file);

  mkdirSync(path.dirname(target), { recursive: true });

  const content = readFileSync(source);

  writeFileSync(target, content);
  digest.update(JSON.stringify([file, createHash('sha256').update(content).digest('hex')]));

  return true;
}

export function snapshotSources(cwd, destination) {
  const root = realpathSync(cwd);
  if (path.relative(root, realpathSync(git(root, ['rev-parse', '--show-toplevel']).trim()))) {
    throw new Error('Run quality reports from the Git repository root.');
  }

  const files = git(root, [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...sourceRoots,
    ...rootFiles,
  ]).split('\0');
  const digest = createHash('sha256');
  let fileCount = 0;
  const inputFiles = [...new Set(files.filter(isSourceFile))].sort((left, right) =>
    left.localeCompare(right, 'en'),
  );

  for (const file of inputFiles) {
    if (copySource(root, destination, file, digest)) fileCount++;
  }

  return {
    baseCommit: git(root, ['rev-parse', 'HEAD']).trim(),
    fileCount,
    sha256: digest.digest('hex'),
  };
}
