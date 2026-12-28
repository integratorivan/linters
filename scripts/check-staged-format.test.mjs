import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

void test('pre-commit checks indexed contents with the project formatter and ignores', (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'atlas-staged-test-'));

  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  const gitEnvNames = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
  const env = { ...process.env };

  for (const name of gitEnvNames.trim().split('\n')) delete env[name];

  const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });

  const write = (file, contents) => writeFileSync(path.join(cwd, file), contents);

  const script = fileURLToPath(new URL('./check-staged-format.mjs', import.meta.url));

  const check = () => spawnSync(process.execPath, [script], { cwd, env, encoding: 'utf8' });

  git('init', '-q');
  git('config', 'core.autocrlf', 'true');
  write('.oxfmtrc.json', '{ "ignorePatterns": ["docs/**"] }\n');
  mkdirSync(path.join(cwd, 'docs'));
  write('docs/ignored.js', 'const bad=1');
  write('some file.js', 'const n=1;\n');
  git('add', '.');
  write('some file.js', 'const n = 1;\n');

  const bad = check();

  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /some file\.js/);
  git('add', 'some file.js');
  write('some file.js', 'const n=2');

  const good = check();

  assert.equal(good.status, 0, good.stdout + good.stderr);
});
