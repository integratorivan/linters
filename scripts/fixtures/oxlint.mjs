import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const oxlint = path.resolve(import.meta.dirname, '../../node_modules/oxlint/bin/oxlint');

export function lintSources(fixture, file, sources, args = []) {
  const directory = path.dirname(file);
  const files = sources.map((_, i) =>
    i === 0 ? file : path.join(directory, `case-${i}-${path.basename(file)}`),
  );

  mkdirSync(path.join(fixture, directory), { recursive: true });
  const written = [];
  try {
    for (const [i, name] of files.entries()) {
      const target = path.join(fixture, name);
      writeFileSync(target, sources[i], { flag: 'wx' });
      written.push(target);
    }

    const result = spawnSync(
      process.execPath,
      [oxlint, '--threads', '1', '-f', 'json', ...args, ...files],
      {
        cwd: fixture,
        encoding: 'utf8',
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
    return [...byFile.values()];
  } finally {
    for (const target of written) unlinkSync(target);
  }
}
