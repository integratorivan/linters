import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const fixture = mkdtempSync(path.join(tmpdir(), 'atlas-stylelint-'));

symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'junction');
cpSync(path.join(root, 'stylelint.config.mjs'), path.join(fixture, 'stylelint.config.mjs'));
after(() => rmSync(fixture, { recursive: true, force: true }));

function lintCss(file, source) {
  const target = path.join(fixture, file);

  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, source);

  try {
    const result = spawnSync(
      process.execPath,
      [path.join(root, 'node_modules/stylelint/bin/stylelint.mjs'), '--formatter', 'json', file],
      { cwd: fixture, encoding: 'utf8' },
    );

    assert.ok([0, 2].includes(result.status), result.stderr || result.stdout);

    const [report] = JSON.parse(result.stderr || result.stdout);

    return {
      status: result.status,
      warnings: report.warnings.map(({ rule, severity, line }) => [rule, severity, line]),
    };
  } finally {
    rmSync(target);
  }
}

void test('Stylelint CLI rejects explicit transition: all everywhere including kit and permits geometry', () => {
  for (const file of ['apps/web/src/probe.css', 'packages/demos/src/kit/probe.css']) {
    const rejected = lintCss(
      file,
      [
        '.a { transition: all 200ms ease; }',
        '.b { transition-property: opacity, ALL; }',
        '.c { transition: opacity 100ms, 250ms all; }',
        '.d { transition: all; }',
      ].join('\n'),
    );

    assert.equal(rejected.status, 2, file);
    assert.deepEqual(
      rejected.warnings,
      [1, 2, 3, 4].map((line) => ['declaration-property-value-disallowed-list', 'error', line]),
      file,
    );

    const allowed = lintCss(
      file,
      [
        '.a { transition: transform 120ms, opacity 100ms; }',
        '.b { transition: color 1s, max-width 200ms ease; }',
        '.c { transition-property: opacity, grid-template-rows, height; }',
        '.d { transition: none; }',
        '.e { transition: var(--all); }',
        '.f { transition: var(--height), color 100ms; }',
        '.g { transition: 120ms ease-out; }',
      ].join('\n'),
    );

    assert.equal(allowed.status, 0, file);
    assert.deepEqual(allowed.warnings, [], file);
  }
});
