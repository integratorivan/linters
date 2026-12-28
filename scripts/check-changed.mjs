import { execFileSync } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { checkBase } from './check-base.mjs';
import { checkFiles } from './check-files.mjs';

const cwd = path.resolve(import.meta.dirname, '..');
const [mode, ...args] = process.argv.slice(2);
const committed = mode === '--committed';
const explicit = mode === '--files';
if (committed && !args[0]) throw new Error('Для проверки коммитов укажи базовый SHA.');

const comparison = explicit ? undefined : mode;
const base = committed ? args[0] : checkBase(comparison);

function gitFiles(args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).split('\0').filter(Boolean);
}

function requestedFiles(paths) {
  if (!paths.length) throw new Error('Укажи хотя бы один путь к файлу.');

  return paths.map((input) => {
    const target = path.resolve(cwd, input);
    if (!statSync(target, { throwIfNoEntry: false })?.isFile())
      throw new Error('Файл проекта не найден: ' + input);

    const file = path.relative(cwd, realpathSync(target));
    const outside = file.startsWith('..' + path.sep) || path.isAbsolute(file);
    if (outside) throw new Error('Файл проекта не найден: ' + input);
    return file.split(path.sep).join('/');
  });
}

function changedFiles() {
  const revisions = committed ? [base, 'HEAD'] : [base];
  const files = gitFiles(['diff', '--diff-filter=ACMRT', '--name-only', '-z', ...revisions, '--']);

  if (!committed) files.push(...gitFiles(['ls-files', '--others', '--exclude-standard', '-z']));

  return [...new Set(files)].filter((file) =>
    statSync(path.join(cwd, file), { throwIfNoEntry: false })?.isFile(),
  );
}

const files = explicit ? requestedFiles(args) : changedFiles();

if (!explicit || files.some((file) => file.startsWith('apps/api/src/migrations/sql/'))) {
  const { assertMigrationHistory } = await import('./migration-history.mjs');

  const migrationBase = committed ? (args[1] ?? base) : base;

  assertMigrationHistory(cwd, migrationBase, committed);
}

const source = explicit ? 'check:files' : 'check:changed';

if (!checkFiles(files, committed ? 'pre-push' : source)) {
  console.error(
    'Если правило вынуждает писать обход или пропускает повторяющийся дефект, добавь пример и предложение в NIT_REVIEW.md.',
  );
  process.exitCode = 1;
}
