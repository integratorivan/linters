import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');

function checkout(t) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'atlas-quality-'));

  t.after(() => rmSync(cwd, { force: true, recursive: true }));

  const env = {
    ...process.env,
    CI: '',
    CI_COMMIT_BEFORE_SHA: '',
    CI_MERGE_REQUEST_DIFF_BASE_SHA: '',
    GIT_CONFIG_GLOBAL: path.join(cwd, 'empty.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
  };

  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'])
    delete env[key];

  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();

  const node = (args, input) =>
    spawnSync(process.execPath, args, { cwd, env, input, encoding: 'utf8' });

  git('init', '-q');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'quality@example.test');
  git('commit', '--allow-empty', '-qm', 'initial');
  symlinkSync(path.join(root, 'node_modules'), path.join(cwd, 'node_modules'), 'junction');

  for (const file of [
    '.githooks/pre-push',
    '.oxlintrc.json',
    '.oxfmtrc.json',
    'stylelint.config.mjs',
    'scripts/lint',
    'scripts/quality',
    'package.json',
    'scripts/check-base.mjs',
    'scripts/check-files.mjs',
    'scripts/check-changed.mjs',
    'scripts/migration-history.mjs',
    'scripts/oxlint-agent-hook.mjs',
    'scripts/install-git-hooks.mjs',
    'apps/api/package.json',
    'apps/api/src/migrations/files.ts',
  ])
    cpSync(path.join(root, file), path.join(cwd, file), { recursive: true });

  mkdirSync(path.join(cwd, 'apps/api/src/migrations/sql'));
  writeFileSync(path.join(cwd, 'apps/api/src/migrations/sql/0001_probe.sql'), 'SELECT 1;\n');
  writeFileSync(path.join(cwd, '.gitignore'), 'node_modules\n');
  git(
    'add',
    '.gitignore',
    '.githooks/pre-push',
    'package.json',
    'scripts',
    'apps',
    '.oxlintrc.json',
    '.oxfmtrc.json',
    'stylelint.config.mjs',
  );
  git('commit', '-qm', 'tools');

  return { cwd, node, git, env };
}

const checkChanged = 'scripts/check-changed.mjs';
const hook = 'scripts/oxlint-agent-hook.mjs';
const probe = 'apps/api/src/probe.js';

function summary(node) {
  const result = node(['scripts/quality/metrics.mjs', '--json']);

  assert.equal(result.status, 0, result.stderr);

  return JSON.parse(result.stdout);
}

void test('a broken edit stays on disk and does not mask other diagnostics', (t) => {
  const { cwd, node } = checkout(t);
  const file = path.join(cwd, probe);
  const broken = 'export const x=;\n';
  const css = 'apps/api/src/bad.css';

  writeFileSync(file, broken);
  writeFileSync(path.join(cwd, css), '.box { color: red; color: blue; }\n');

  const result = node([checkChanged]);
  const output = result.stdout + result.stderr;

  assert.equal(result.status, 1, output);
  assert.match(output, /probe\.js/);
  assert.match(output, /declaration-block-no-duplicate-properties/);
  assert.match(output, /NIT_REVIEW.md/);

  const event = JSON.stringify({ tool_input: { file_path: file } });
  const failed = node([hook], event);

  assert.equal(failed.status, 2, failed.stderr);
  assert.match(failed.stderr, /probe\.js/);
  assert.doesNotMatch(failed.stderr, /bad\.css/);
  assert.equal(readFileSync(file, 'utf8'), broken);
  assert.equal(
    summary(node).checks.reduce((total, row) => total + row.failures, 0),
    2,
  );
  writeFileSync(file, 'export const value = 1;\n');
  assert.equal(node([hook], event).status, 0);
  assert.equal(node([checkChanged, '--files']).status, 1);
});

void test('committed diff rejects violations, ignores unrelated drafts and keeps metrics private', (t) => {
  const { cwd, node, git } = checkout(t);
  const base = git('rev-parse', 'HEAD');

  const run = () => node([checkChanged, '--committed', base]);

  const value = 'export const privateName = (n) => (n ? (n > 1 ? 2 : 1) : 0);\n';

  writeFileSync(path.join(cwd, probe), value);
  git('add', probe);
  git('commit', '-qm', 'bad condition');

  const failed = run();

  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.match(failed.stdout, /no-nested-ternary/);

  const row = summary(node).rules.find((item) => item.rule.endsWith('no-nested-ternary'));

  assert.equal(row.hits, 1);
  assert.equal(node(['scripts/quality/metrics.mjs', 'feedback', row.rule, 'useful']).status, 0);

  writeFileSync(path.join(cwd, probe), 'export const privateName = 1;\n');
  git('commit', '-qam', 'simplify');
  writeFileSync(path.join(cwd, 'draft.js'), 'export const unfinished = ;\n');

  const passed = run();

  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.equal(node([checkChanged, base]).status, 1);

  const report = summary(node);
  const push = report.checks.find((item) => item.source === 'pre-push');

  assert.equal(push.runs, 2);
  assert.equal(push.failures, 1);
  assert.equal(report.rules.find((item) => item.rule === row.rule).useful, 1);

  const dir = path.resolve(cwd, git('rev-parse', '--git-common-dir'), 'atlas-quality/checks');

  for (const name of readdirSync(dir))
    assert.doesNotMatch(
      readFileSync(path.join(dir, name), 'utf8'),
      /probe\.js|privateName|unfinished|draft\.js/,
    );
});

void test('feedback survives expiry of the original hit and can precede the next one', (t) => {
  const { cwd, git, node } = checkout(t);
  const dir = path.resolve(cwd, git('rev-parse', '--git-common-dir'), 'atlas-quality/checks');
  const rule = 'atlas/readable-conditions';
  const hit = { source: 'check:files', durationMs: 42, failed: true, hits: { [rule]: 1 } };

  function record(daysAgo, entry) {
    const day = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);

    writeFileSync(path.join(dir, day + '.jsonl'), JSON.stringify(entry) + '\n');
  }

  mkdirSync(dir, { recursive: true });
  record(30, hit);
  record(21, { rule, outcome: 'workaround' });
  record(10, hit);

  const report = summary(node);

  assert.equal(report.rules[0].hits, 1);
  assert.equal(report.rules[0].workaround, 1);
  assert.equal(report.checks[0].runs, 1);
  const manual = node([
    'scripts/quality/metrics.mjs',
    'feedback',
    'color-no-invalid-hex',
    'useful',
  ]);

  assert.equal(manual.status, 0, manual.stderr);
  const css = summary(node).rules.find((item) => item.rule === 'color-no-invalid-hex');

  assert.equal(css.hits, 0);
  assert.equal(css.useful, 1);
});

void test('draft migrations cannot block a push or fill a gap in its history', (t) => {
  const { cwd, node, git } = checkout(t);
  const base = git('rev-parse', 'HEAD');

  const run = () => node([checkChanged, '--committed', base]);

  const migrations = path.join(cwd, 'apps/api/src/migrations/sql');

  writeFileSync(path.join(migrations, '0003_gap.sql'), 'SELECT 3;\n');

  assert.equal(run().status, 0);
  assert.equal(node([checkChanged, '--files', 'package.json']).status, 0);
  const gap = node([checkChanged, '--files', 'apps/api/src/migrations/sql/0003_gap.sql']);

  assert.match(gap.stderr, /Expected migration 0002/);
  git('add', 'apps/api/src/migrations/sql/0003_gap.sql');
  git('commit', '-qm', 'leave a gap');
  writeFileSync(path.join(migrations, '0002_draft.sql'), 'SELECT 2;\n');
  assert.match(run().stderr, /Expected migration 0002/);
});

function pushFixture(t) {
  const { cwd, git, node, env } = checkout(t);
  const remote = path.join(cwd, '.git/remote.git');

  git('init', '--bare', '-q', remote);
  git('remote', 'add', 'origin', remote);
  git('update-ref', 'refs/remotes/origin/develop', 'HEAD');
  assert.equal(node(['scripts/install-git-hooks.mjs']).status, 0);

  const push = (...refs) =>
    spawnSync('git', ['push', 'origin', ...refs], { cwd, env, encoding: 'utf8' });

  return { cwd, git, push };
}

void test('pre-push protects develop migrations but allows revisions within a feature branch', (t) => {
  const { cwd, git, push } = pushFixture(t);
  const migrations = 'apps/api/src/migrations/sql/';
  const branch = 'HEAD:refs/heads/feature';

  function change(name, sql) {
    writeFileSync(path.join(cwd, migrations, name), sql);
    git('add', migrations);
    git('commit', '-qm', name);
    return push(branch);
  }

  const first = change('0002_new.sql', 'SELECT 2;\n');

  assert.equal(first.status, 0, first.stderr);
  const amended = change('0002_new.sql', 'SELECT 3;\n');

  assert.equal(amended.status, 0, amended.stderr);
  const rejected = change('0001_probe.sql', 'SELECT 4;\n');

  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /0001_probe.sql/);
});

void test('pre-push checks outgoing commits against a real Git remote', (t) => {
  const { cwd, git, push } = pushFixture(t);

  function commit(value) {
    writeFileSync(path.join(cwd, probe), value);
    git('add', probe);
    git('commit', '-qm', 'change');
  }

  const branch = 'HEAD:refs/heads/feature';
  const good = 'export const count = 1;\n';
  const bad = 'export const count = ;\n';

  commit(bad);
  git('commit', '--allow-empty', '-qm', 'tip');
  const first = push(branch);

  assert.notEqual(first.status, 0);
  assert.match(first.stdout + first.stderr, /probe\.js/);
  assert.equal(git('ls-remote', '--heads', 'origin'), '');

  commit(good);
  writeFileSync(path.join(cwd, 'draft.js'), bad);
  const accepted = push(branch, 'HEAD:refs/heads/copy');

  assert.equal(accepted.status, 0, accepted.stderr);
  const tip = git('rev-parse', 'HEAD');

  commit(bad);
  const update = push(branch);

  assert.notEqual(update.status, 0);
  assert.match(update.stdout + update.stderr, /probe\.js/);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/feature'), tip + '\trefs/heads/feature');
  assert.match(push(tip + ':refs/heads/not-head').stderr, /текущий коммит/);

  writeFileSync(path.join(cwd, probe), good);
  assert.match(push(branch).stderr, /незакоммиченные/);
  assert.equal(push(':refs/heads/copy').status, 0);
  assert.equal(git('ls-remote', 'origin', 'refs/heads/copy'), '');
});

void test('full pre-push runs CI once for multiple refs and blocks publication on failure', (t) => {
  const { cwd, git, push } = pushFixture(t);

  git('config', 'atlasfactory.fullPrePush', 'true');
  writeFileSync(path.join(cwd, 'scripts/ci-checks.sh'), 'echo "checks $1" >&2\nexit 1\n');
  git('add', 'scripts/ci-checks.sh');
  git('commit', '-qm', 'failing checks');

  const result = push('HEAD:refs/heads/feature', 'HEAD:refs/heads/copy');

  assert.notEqual(result.status, 0);
  assert.equal(result.stderr.match(/checks all/g)?.length, 1, result.stderr);
  assert.equal(git('ls-remote', '--heads', 'origin'), '');
});

void test('local setup enables Git hooks without replacing an existing configuration', (t) => {
  const { git, node } = checkout(t);
  const setup = ['scripts/install-git-hooks.mjs'];

  assert.equal(node(setup).status, 0);
  assert.equal(git('config', '--local', '--get', 'core.hooksPath'), '.githooks');
  git('config', '--local', 'core.hooksPath', 'custom');
  assert.match(node(setup).stderr, /core.hooksPath/);
  assert.equal(git('config', '--local', '--get', 'core.hooksPath'), 'custom');
});
