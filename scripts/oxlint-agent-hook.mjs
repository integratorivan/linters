import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const event = JSON.parse(readFileSync(0, 'utf8'));
const input = event.tool_input?.file_path;
if (!input) process.exit(0);

const target = path.resolve(root, input);
if (!statSync(target, { throwIfNoEntry: false })?.isFile()) process.exit(0);

const file = path.relative(root, realpathSync(target));
if (file.startsWith('..' + path.sep) || path.isAbsolute(file)) process.exit(0);

const result = spawnSync(process.execPath, ['scripts/check-changed.mjs', '--files', file], {
  cwd: root,
  encoding: 'utf8',
});
if (result.status === 0) process.exit(0);

process.stderr.write(
  `Проверка ${file} не прошла:\n${result.error?.message ?? ''}${result.stdout ?? ''}${result.stderr ?? ''}`,
);
process.exit(2);
