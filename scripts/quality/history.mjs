import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

function directory() {
  const cwd = path.resolve(import.meta.dirname, '../..');
  const dir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
  }).trim();

  const root = path.resolve(cwd, dir, 'atlas-quality/checks');

  mkdirSync(root, { recursive: true, mode: 0o700 });

  return root;
}

function date(daysAgo = 0) {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

export function append(entry) {
  const file = path.join(directory(), date() + '.jsonl');

  appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 });
}

export function recordCheck(entry) {
  if (process.env.CI) return;

  try {
    append(entry);
  } catch {
    console.error('Не удалось записать локальные метрики.');
  }
}

export function* history() {
  const dir = directory();
  const start = date(29);

  for (const name of readdirSync(dir).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)) continue;

    const file = path.join(dir, name);

    if (name < start) {
      rmSync(file, { force: true });
      continue;
    }

    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;

      try {
        yield JSON.parse(line);
      } catch {
        console.error('Пропущена повреждённая запись в ' + name);
      }
    }
  }
}
