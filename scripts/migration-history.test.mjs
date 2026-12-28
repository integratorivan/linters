import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  symlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { before, test } from 'node:test';
import { checkBase } from './check-base.mjs';
import { assertMigrationHistory } from './migration-history.mjs';

before(() => {
  const local = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });

  for (const key of local.trim().split('\n')) delete process.env[key];
});

function repository(cwd) {
  return (...args) =>
    execFileSync('git', ['-c', 'user.email=test@example.test', '-c', 'user.name=Test', ...args], {
      cwd,
      encoding: 'utf8',
    }).trim();
}

void test('migration history rejects edits, deletes, renames, staged and committed changes', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'atlas-migrations-git-'));

  const git = repository(cwd);

  const migration = 'apps/api/src/migrations/sql/0001_initial.sql';
  const target = path.join(cwd, migration);
  const next = path.join(cwd, 'apps/api/src/migrations/sql/0002_next.sql');

  try {
    mkdirSync(path.dirname(target), { recursive: true });
    git('init', '-q');
    writeFileSync(target, 'SELECT 1;\n');
    git('add', '.');
    git('commit', '-qm', 'initial');

    const base = git('rev-parse', 'HEAD');

    assert.doesNotThrow(() => assertMigrationHistory(cwd, base));
    writeFileSync(next, 'SELECT 2;\n');
    assert.doesNotThrow(() => assertMigrationHistory(cwd, base));
    writeFileSync(path.join(cwd, 'apps/api/src/migrations/sql/0004_gap.sql'), 'SELECT 4;\n');
    assert.throws(() => assertMigrationHistory(cwd, base), /Expected migration 0003/);
    rmSync(path.join(cwd, 'apps/api/src/migrations/sql/0004_gap.sql'));
    writeFileSync(target, 'SELECT 3;\n');
    assert.throws(() => assertMigrationHistory(cwd, base), /0001_initial/);
    git('add', '.');
    assert.throws(() => assertMigrationHistory(cwd, base), /0001_initial/);
    git('commit', '-qm', 'changed');
    assert.throws(() => assertMigrationHistory(cwd, base), /0001_initial/);
    git('restore', '--source', base, '--', migration);
    assert.doesNotThrow(() => assertMigrationHistory(cwd, base));
    rmSync(target);
    assert.throws(() => assertMigrationHistory(cwd, base), /0001_initial/);
    writeFileSync(target, 'SELECT 1;\n');
    renameSync(target, next);
    assert.throws(() => assertMigrationHistory(cwd, base), /0001_initial/);
    assert.throws(() => assertMigrationHistory(cwd, 'missing-base'));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

void test('migration and changed checks share explicit, MR, push and local base selection', () => {
  assert.equal(
    checkBase('explicit', { CI: 'true', CI_MERGE_REQUEST_DIFF_BASE_SHA: 'mr' }),
    'explicit',
  );
  assert.equal(
    checkBase(undefined, {
      CI: 'true',
      CI_MERGE_REQUEST_DIFF_BASE_SHA: 'mr',
      CI_COMMIT_BEFORE_SHA: 'push',
    }),
    'mr',
  );
  assert.equal(checkBase(undefined, { CI: 'true', CI_COMMIT_BEFORE_SHA: 'push' }), 'push');
  assert.equal(checkBase(undefined, { CI: 'true', CI_COMMIT_BEFORE_SHA: '00000' }), 'HEAD^');
  assert.equal(checkBase(undefined, {}), 'HEAD');
});

void test('full and changed CLI checks reject deleted migrations before lint file filtering', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const cwd = mkdtempSync(path.join(tmpdir(), 'atlas-migrations-cli-'));

  symlinkSync(path.join(root, 'node_modules'), path.join(cwd, 'node_modules'), 'junction');

  const git = repository(cwd);

  const migration = 'apps/api/src/migrations/sql/0001_initial.sql';

  try {
    for (const file of [
      'scripts/check-base.mjs',
      'scripts/check-changed.mjs',
      'scripts/check-files.mjs',
      'scripts/quality/history.mjs',
      'scripts/check-migrations.mjs',
      'scripts/migration-history.mjs',
      'scripts/run-silent.mjs',
      'apps/api/src/migrations/files.ts',
      'package.json',
    ]) {
      mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      cpSync(path.join(root, file), path.join(cwd, file));
    }

    mkdirSync(path.dirname(path.join(cwd, migration)), { recursive: true });
    writeFileSync(path.join(cwd, migration), 'SELECT 1;\n');
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'initial');

    const base = git('rev-parse', 'HEAD');

    git('commit', '--allow-empty', '-qm', 'second');
    rmSync(path.join(cwd, migration));

    const cases = [
      { command: process.execPath, args: ['scripts/check-migrations.mjs'], environment: {} },
      { command: process.execPath, args: ['scripts/check-changed.mjs'], environment: {} },
      { command: process.execPath, args: ['scripts/check-changed.mjs', base], environment: {} },
      {
        command: process.execPath,
        args: ['scripts/check-changed.mjs'],
        environment: { CI: 'true', CI_MERGE_REQUEST_DIFF_BASE_SHA: base },
      },
      {
        command: process.execPath,
        args: ['scripts/check-migrations.mjs'],
        environment: { CI: 'true', CI_COMMIT_BEFORE_SHA: base },
      },
      {
        command: process.execPath,
        args: ['scripts/check-migrations.mjs'],
        environment: { CI: 'true' },
      },
      { command: 'npm', args: ['run', 'check'], environment: {} },
    ];

    for (const { command, args, environment } of cases) {
      const env = {
        ...process.env,
        CI: '',
        CI_MERGE_REQUEST_DIFF_BASE_SHA: '',
        CI_COMMIT_BEFORE_SHA: '',
        ...environment,
      };
      const result = spawnSync(command, args, { cwd, env, encoding: 'utf8' });

      assert.notEqual(result.status, 0, args.join(' '));
      assert.match(result.stderr + result.stdout, /SQL-миграции.*неизменяемы/);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
