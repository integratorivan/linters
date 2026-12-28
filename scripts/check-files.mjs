import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { recordCheck } from './quality/history.mjs';

const cwd = path.resolve(import.meta.dirname, '..');

function* inputBatches(inputs) {
  let batch = [];
  let length = 0;

  for (const input of inputs) {
    const size = Buffer.byteLength(input) + 3;

    if (batch.length && length + size > 24_000) {
      yield batch;
      batch = [];
      length = 0;
    }

    batch.push(input);
    length += size;
  }

  if (batch.length) yield batch;
}

function check(tool, args, inputs, executable = tool, hits, quietOnPass = false) {
  let passed = true;
  const cli = path.join(cwd, 'node_modules', tool, 'bin', executable);
  const verbose = process.env.VERBOSE === '1' || Boolean(process.env.CI);
  const muteSuccess = quietOnPass && !verbose;

  for (const batch of inputBatches(inputs)) {
    let stdio = 'inherit';
    if (hits) stdio = ['ignore', 'pipe', 'inherit'];
    else if (muteSuccess) stdio = ['ignore', 'pipe', 'pipe'];

    const result = spawnSync(process.execPath, [cli, ...args, '--', ...batch], {
      cwd,
      stdio,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.error) throw result.error;

    if (hits && result.stdout) {
      process.stdout.write(result.stdout);

      for (const [, rule] of result.stdout.matchAll(
        /:\d+:\d+: (?:error|warning) ([\w@/-]+(?:\([\w/-]+\))?):/g,
      )) {
        const name = rule.replace(/\((.+)\)$/, '/$1');

        hits.set(name, (hits.get(name) ?? 0) + 1);
      }
    }

    if (result.status !== 0) {
      if (muteSuccess) {
        if (result.stdout) process.stdout.write(result.stdout);
        if (result.stderr) process.stderr.write(result.stderr);
      }
      passed = false;
    }
  }

  return passed;
}

export function checkFiles(files, source) {
  const start = performance.now();
  const hits = new Map();
  const results = [
    check(
      'eslint',
      ['--config', 'scripts/lint/astro.config.mjs'],
      files.filter((file) => file.endsWith('.astro')),
      'eslint.js',
    ),
    check(
      'oxlint',
      ['--type-aware', '--deny-warnings', '--no-error-on-unmatched-pattern', '-f', 'agent'],
      files.filter((file) => /\.(?:[cm]?[jt]sx?|astro)$/.test(file)),
      'oxlint',
      hits,
    ),
    check(
      'stylelint',
      [],
      files.filter((file) => /^(apps|packages)\/.*\.css$/u.test(file)),
      'stylelint.mjs',
    ),
    check('oxfmt', ['--check', '--no-error-on-unmatched-pattern'], files, 'oxfmt', undefined, true),
  ];
  const passed = results.every(Boolean);

  recordCheck({
    source,
    durationMs: Math.round(performance.now() - start),
    failed: !passed,
    hits: Object.fromEntries(hits),
  });

  return passed;
}
