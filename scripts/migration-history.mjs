import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const { readMigrations } = await tsImport('../apps/api/src/migrations/files.ts', import.meta.url);

const directory = 'apps/api/src/migrations/sql/';

function committedFiles(cwd) {
  return execFileSync('git', ['ls-tree', '--name-only', '-z', 'HEAD', '--', directory], {
    cwd,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
    .map((file) => file.slice(directory.length));
}

function changedMigrations(cwd, base, committed) {
  return execFileSync(
    'git',
    [
      'diff',
      '--no-renames',
      '--diff-filter=MDT',
      '--name-only',
      '-z',
      base,
      ...(committed ? ['HEAD'] : []),
      '--',
      directory + '*.sql',
    ],
    { cwd, encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
}

export function assertMigrationHistory(cwd, base, committed = false) {
  const changed = changedMigrations(cwd, base, committed);
  if (changed.length)
    throw new Error(
      `SQL-миграции из ${base} неизменяемы. Добавь новую миграцию:\n${changed.join('\n')}`,
    );

  const names = committed ? committedFiles(cwd) : undefined;

  readMigrations(pathToFileURL(path.join(cwd, directory)), names);
}
