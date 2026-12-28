import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const oxlint = path.resolve(import.meta.dirname, '../../node_modules/oxlint/bin/oxlint');

function runWave(fixture, wave, args) {
  const written = [];
  const files = wave.map((item) => item.targetPath);

  try {
    for (const item of wave) {
      const fullPath = path.join(fixture, item.targetPath);
      mkdirSync(path.dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, item.source, { flag: 'wx' });
      written.push(fullPath);
    }

    const result = spawnSync(
      process.execPath,
      [oxlint, '--threads', '1', '-f', 'json', ...args, ...files],
      {
        cwd: fixture,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      },
    );

    assert.ifError(result.error);
    assert.ok([0, 1].includes(result.status), result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.number_of_files, files.length);

    const byFile = new Map(files.map((name) => [path.normalize(name), []]));
    for (const item of report.diagnostics) {
      const findings = byFile.get(path.normalize(item.filename));
      assert.ok(findings && item.code, JSON.stringify(item));
      findings.push(item);
    }

    return wave.map((item) => byFile.get(path.normalize(item.targetPath)));
  } finally {
    for (const fullPath of written) unlinkSync(fullPath);
  }
}

export function lintBatch(fixture, entries, args = []) {
  const waves = [];
  const results = Array.from({ length: entries.length }, () => []);

  for (const [index, entry] of entries.entries()) {
    const directory = path.dirname(entry.file);
    const base = path.basename(entry.file);
    const targetPath = entry.exactPath
      ? path.normalize(entry.file)
      : path.normalize(path.join(directory, `case-${index}-${base}`));

    let wave = waves.find((candidate) => !candidate.used.has(targetPath));
    if (!wave) {
      wave = { used: new Set(), items: [] };
      waves.push(wave);
    }
    wave.used.add(targetPath);
    wave.items.push({ index, targetPath, source: entry.source });
  }

  for (const wave of waves) {
    const waveFindings = runWave(fixture, wave.items, args);
    for (const [i, findings] of waveFindings.entries()) {
      results[wave.items[i].index] = findings;
    }
  }

  return results;
}

export function createLintSuite(fixture) {
  const groups = new Map();
  let evaluated = null;

  function evaluate() {
    if (evaluated) return evaluated;
    evaluated = new Map();
    for (const [groupKey, group] of groups) {
      evaluated.set(groupKey, lintBatch(fixture, group.entries, group.args));
    }
    return evaluated;
  }

  function enqueue(file, source, options = {}) {
    if (evaluated) throw new Error('Cannot enqueue lint cases after suite evaluation.');
    const args = options.args ?? [];
    const key = JSON.stringify(args);
    let group = groups.get(key);
    if (!group) {
      group = { args, entries: [] };
      groups.set(key, group);
    }
    const index = group.entries.length;
    group.entries.push({ file, source, exactPath: Boolean(options.exactPath) });
    return () => evaluate().get(key)[index];
  }

  return { enqueue };
}
