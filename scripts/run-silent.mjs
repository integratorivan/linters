import { spawn } from 'node:child_process';
import { closeSync, globSync, mkdtempSync, openSync, readSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(import.meta.dirname, '..');
const HEAD_BYTES = 24 * 1024;
const TAIL_BYTES = 24 * 1024;
const MAX_INLINE_BYTES = HEAD_BYTES + TAIL_BYTES;
const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function exitCodeForSignal(signal) {
  const number = os.constants.signals[signal];
  return 128 + (number ?? 1);
}

export function npmCommand(args, env = process.env, platform = process.platform) {
  if (env.npm_execpath) return { command: process.execPath, args: [env.npm_execpath, ...args] };
  if (platform === 'win32') {
    return { command: env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] };
  }
  return { command: 'npm', args };
}

function trimUtf8Slice(buffer, trimStart, trimEnd) {
  let start = 0;
  let end = buffer.length;

  if (trimStart) {
    while (start < end && (buffer[start] & 0xc0) === 0x80) start += 1;
  }

  if (trimEnd && end > start) {
    let cursor = end - 1;
    while (cursor >= start && (buffer[cursor] & 0xc0) === 0x80) cursor -= 1;
    if (cursor >= start && buffer[cursor] >= 0xc0) {
      const byte = buffer[cursor];
      let expected = 2;
      if ((byte & 0xf8) === 0xf0) expected = 4;
      else if ((byte & 0xf0) === 0xe0) expected = 3;
      if (end - cursor < expected) end = cursor;
    }
  }

  return buffer.subarray(start, end).toString('utf8');
}

function readLogExcerpt(logPath) {
  const { size } = statSync(logPath);
  if (size === 0) return '';

  const fd = openSync(logPath, 'r');
  try {
    if (size <= MAX_INLINE_BYTES) {
      const full = Buffer.allocUnsafe(size);
      const bytesRead = readSync(fd, full, 0, size, 0);
      return full.subarray(0, bytesRead).toString('utf8');
    }

    const head = Buffer.allocUnsafe(HEAD_BYTES);
    const headRead = readSync(fd, head, 0, HEAD_BYTES, 0);
    const tail = Buffer.allocUnsafe(TAIL_BYTES);
    const tailRead = readSync(fd, tail, 0, TAIL_BYTES, size - TAIL_BYTES);
    const omitted = size - headRead - tailRead;
    const headText = trimUtf8Slice(head.subarray(0, headRead), false, true);
    const tailText = trimUtf8Slice(tail.subarray(0, tailRead), true, false);

    return `${headText}\n\n... [пропущено ${omitted} байт; полный лог: ${logPath}] ...\n\n${tailText}`;
  } finally {
    closeSync(fd);
  }
}

function spawnWithResult(command, args, options) {
  return new Promise((resolve) => {
    const detached = Boolean(options.detached);
    const child = spawn(command, args, options);
    let spawnError = null;

    const killChildTree = (signal) => {
      if (!child.pid) return;
      try {
        if (detached) process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch {
        // Process already exited.
      }
    };

    const handlers = FORWARDED_SIGNALS.map((sig) => {
      const listener = () => killChildTree(sig);
      process.on(sig, listener);
      return [sig, listener];
    });

    const cleanupListeners = () => {
      for (const [sig, listener] of handlers) process.off(sig, listener);
    };

    child.on('error', (error) => {
      spawnError = error;
    });

    child.on('close', (code, signal) => {
      cleanupListeners();
      if (detached) killChildTree('SIGTERM');
      resolve({ code, signal, error: spawnError });
    });
  });
}

async function runPassthroughStep(step, cwd, env) {
  const result = await spawnWithResult(step.command, step.args, {
    cwd,
    env,
    stdio: 'inherit',
  });

  if (result.error) {
    process.stderr.write(`${result.error.message}\n`);
    return 1;
  }
  if (result.signal) return exitCodeForSignal(result.signal);
  return result.code ?? 1;
}

async function runSilentStep(step, cwd, env, stdout, stderr) {
  const start = performance.now();
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'atlas-silent-'));
  const slug = step.label.replace(/[^a-z0-9_-]+/giu, '-');
  const logPath = path.join(tempDir, `${slug}.log`);
  const logFd = openSync(logPath, 'w', 0o600);
  let result;

  try {
    result = await spawnWithResult(step.command, step.args, {
      cwd,
      env,
      stdio: ['ignore', logFd, logFd],
      detached: process.platform !== 'win32',
    });
  } finally {
    closeSync(logFd);
  }

  const duration = formatDuration(Math.round(performance.now() - start));
  const succeeded = !result.error && !result.signal;

  if (succeeded && result.code === 0) {
    rmSync(tempDir, { recursive: true, force: true });
    stdout.write(`✓ ${step.label} (${duration})\n`);
    return 0;
  }

  const status = result.signal ? exitCodeForSignal(result.signal) : result.code || 1;
  const reason = result.signal ? `signal ${result.signal}` : `exit ${status}`;

  stderr.write(`✗ ${step.label} (${reason}, ${duration}) — лог: ${logPath}\n`);
  if (result.error) stderr.write(`${result.error.message}\n`);

  const excerpt = readLogExcerpt(logPath);
  if (excerpt) {
    stderr.write(excerpt);
    if (!excerpt.endsWith('\n')) stderr.write('\n');
  }

  return status;
}

export async function runSteps(steps, options = {}) {
  const cwd = options.cwd ?? rootDir;
  const env = options.env ?? process.env;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const passthrough = env.VERBOSE === '1' || Boolean(env.CI);

  for (const step of steps) {
    const status = passthrough
      ? await runPassthroughStep(step, cwd, env)
      : await runSilentStep(step, cwd, env, stdout, stderr);

    if (status !== 0) return status;
  }

  return 0;
}

function suiteSteps(suite, cwd, env) {
  const runNpm = (script) => ({ label: script, ...npmCommand(['run', script], env) });

  if (suite === 'check') {
    return [
      runNpm('check:migrations'),
      runNpm('contracts:check'),
      runNpm('lint'),
      runNpm('format:check'),
      runNpm('typecheck'),
    ];
  }

  if (suite === 'test') {
    const scriptTests = globSync('scripts/*.test.mjs', { cwd }).sort();
    const turboCli = path.join(cwd, 'node_modules', 'turbo', 'bin', 'turbo');
    return [
      { label: 'test:scripts', command: process.execPath, args: ['--test', ...scriptTests] },
      { label: 'test:workspaces', command: process.execPath, args: [turboCli, 'test'] },
    ];
  }

  throw new Error(
    `Неизвестный набор проверок: ${suite ?? '(не указан)'}. Ожидался check или test.`,
  );
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  const steps = suiteSteps(process.argv[2], rootDir, process.env);
  process.exitCode = await runSteps(steps);
}
