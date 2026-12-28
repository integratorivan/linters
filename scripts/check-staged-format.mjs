import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function gitPaths(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).split('\0').filter(Boolean);
}

const staged = gitPaths(['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z']);

if (staged.length) {
  const configs = gitPaths([
    'ls-files',
    '-z',
    '--',
    ':(glob)**/.gitignore',
    ':(glob)**/.editorconfig',
    ':(glob)**/.oxfmtrc*',
    ':(glob)**/.prettierignore',
  ]);
  const checkout = mkdtempSync(path.join(tmpdir(), 'atlas-staged-format-'));

  try {
    const files = [...new Set([...staged, ...configs])];

    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        'checkout-index',
        '--stdin',
        '-z',
        '--prefix=' + checkout + '/',
      ],
      {
        input: files.join('\0') + '\0',
      },
    );

    const cli = fileURLToPath(new URL('../node_modules/oxfmt/bin/oxfmt', import.meta.url));
    const result = spawnSync(
      process.execPath,
      [cli, '--check', '--no-error-on-unmatched-pattern', '.'],
      {
        cwd: checkout,
        stdio: 'inherit',
      },
    );
    if (result.error) throw result.error;

    process.exitCode = result.status ?? 1;
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}
