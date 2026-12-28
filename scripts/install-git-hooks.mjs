import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const cwd = path.resolve(import.meta.dirname, '..');

function install() {
  if (process.env.CI || !existsSync(path.join(cwd, '.git'))) return;

  const config = spawnSync('git', ['config', '--get', 'core.hooksPath'], {
    cwd,
    encoding: 'utf8',
  });

  if (config.error) throw config.error;

  if (config.status === 1) {
    execFileSync('git', ['config', '--local', 'core.hooksPath', '.githooks'], { cwd });
    return;
  }

  if (config.status !== 0) throw new Error(config.stderr);

  if (config.stdout.trim() !== '.githooks')
    console.warn(
      'Задан свой core.hooksPath. Подключи .githooks/pre-push в текущем хуке для обязательной проверки.',
    );
}

install();
