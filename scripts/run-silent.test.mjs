import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { npmCommand, runSteps } from './run-silent.mjs';

function captureStream() {
  const chunks = [];
  return {
    write(chunk) {
      chunks.push(String(chunk));
    },
    text() {
      return chunks.join('');
    },
  };
}

void test('silent step compresses large passing output to one line and cleans up temp log', async () => {
  const stdout = captureStream();
  const stderr = captureStream();
  const script =
    'for (let i = 0; i < 400; i++) console.log("ok " + i); console.error(" benign stderr ");';

  const status = await runSteps(
    [{ label: 'unit:green', command: process.execPath, args: ['-e', script] }],
    { env: { ...process.env, CI: '', VERBOSE: '' }, stdout, stderr },
  );

  assert.equal(status, 0);
  assert.match(stdout.text(), /^✓ unit:green \(\d+(?:ms|\.\ds)\)\n$/u);
  assert.equal(stderr.text(), '');
});

void test('failing step preserves early error, tail summary, full log file and stops pipeline', async (t) => {
  const stdout = captureStream();
  const stderr = captureStream();
  let secondRan = false;

  const failingScript = [
    'console.log("EARLY_FAILURE: Первый тест упал на кириллице");',
    'console.error("STACK_MARKER: expected 200, got 500");',
    'const filler = "ok filler line — проверка кириллической границы UTF-8\\n";',
    'for (let i = 0; i < 1400; i++) process.stdout.write(filler);',
    'console.log("TAIL_SUMMARY: 1399 passed, 1 failed");',
    'process.exit(3);',
  ].join(' ');

  const status = await runSteps(
    [
      { label: 'test:early-fail', command: process.execPath, args: ['-e', failingScript] },
      {
        label: 'never:runs',
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
      },
    ],
    {
      env: { ...process.env, CI: '', VERBOSE: '' },
      stdout: {
        write(chunk) {
          if (String(chunk).includes('never:runs')) secondRan = true;
          stdout.write(chunk);
        },
      },
      stderr,
    },
  );

  const errText = stderr.text();
  const logMatch = /лог: ([^\n]+)\n/u.exec(errText);
  assert.ok(logMatch, errText);
  const logPath = logMatch[1];
  t.after(() => rmSync(path.dirname(logPath), { recursive: true, force: true }));

  assert.equal(status, 3);
  assert.equal(secondRan, false);
  assert.equal(stdout.text(), '');
  assert.match(errText, /^✗ test:early-fail \(exit 3, /u);
  assert.match(errText, /EARLY_FAILURE: Первый тест упал на кириллице/u);
  assert.match(errText, /STACK_MARKER: expected 200, got 500/u);
  assert.match(errText, /\.\.\. \[пропущено \d+ байт; полный лог:/u);
  assert.match(errText, /TAIL_SUMMARY: 1399 passed, 1 failed/u);
  assert.doesNotMatch(errText, /\uFFFD/u);
  assert.equal(existsSync(logPath), true);
  assert.ok(readFileSync(logPath, 'utf8').length > 60_000);
});

void test('signal termination never masks status===null as success and leaves no grandchild running', async (t) => {
  const stdout = captureStream();
  const stderr = captureStream();

  const selfSignalScript =
    'process.stdout.write("before-sigterm\\n"); process.kill(process.pid, "SIGTERM");';
  const signalStatus = await runSteps(
    [{ label: 'sigterm:step', command: process.execPath, args: ['-e', selfSignalScript] }],
    { env: { ...process.env, CI: '', VERBOSE: '' }, stdout, stderr },
  );

  const errText = stderr.text();
  const logMatch = /лог: ([^\n]+)\n/u.exec(errText);
  if (logMatch) t.after(() => rmSync(path.dirname(logMatch[1]), { recursive: true, force: true }));

  assert.notEqual(signalStatus, 0);
  assert.match(errText, /signal SIGTERM/u);
  assert.match(errText, /before-sigterm/u);

  if (process.platform === 'win32') return;

  const childCode = [
    'const g = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(()=>{}, 1000)"]);',
    'console.log("GRANDCHILD:" + g.pid);',
    'process.kill(process.ppid, "SIGTERM");',
  ].join('\n');
  const runnerScript = [
    'import { runSteps } from "./scripts/run-silent.mjs";',
    `const childCode = ${JSON.stringify(childCode)};`,
    'process.exitCode = await runSteps([{ label: "tree", command: process.execPath, args: ["-e", childCode] }], { env: { ...process.env, CI: "", VERBOSE: "" } });',
  ].join('\n');

  const runner = spawn(process.execPath, ['--input-type=module', '-e', runnerScript], {
    cwd: path.resolve(import.meta.dirname, '..'),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const { code, errOut } = await new Promise((resolve) => {
    let text = '';
    runner.stderr.on('data', (chunk) => {
      text += String(chunk);
    });
    runner.on('close', (exitCode) => resolve({ code: exitCode, errOut: text }));
  });

  const treeLog = /лог: ([^\n]+)\n/u.exec(errOut)?.[1];
  if (treeLog) t.after(() => rmSync(path.dirname(treeLog), { recursive: true, force: true }));

  assert.notEqual(code, 0);
  const pidMatch = /GRANDCHILD:(\d+)/u.exec(errOut);
  assert.ok(pidMatch, errOut);
  const grandchildPid = Number(pidMatch[1]);

  await t.waitFor(() => assert.throws(() => process.kill(grandchildPid, 0), { code: 'ESRCH' }));
});

void test('VERBOSE=1 streams output live and npmCommand uses npm_execpath before platform fallback', async () => {
  const inherited = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'import { runSteps } from "./scripts/run-silent.mjs"; process.exitCode = await runSteps([{ label: "live", command: process.execPath, args: ["-e", "console.log(\\"LIVE_LINE\\")"] }], { env: { ...process.env, VERBOSE: "1", CI: "" } });',
      ],
      { cwd: path.resolve(import.meta.dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += String(chunk);
    });
    child.on('close', (code) => resolve({ code, out }));
  });

  assert.equal(inherited.code, 0);
  assert.match(inherited.out, /LIVE_LINE/u);
  assert.doesNotMatch(inherited.out, /✓ live/u);

  assert.deepEqual(npmCommand(['run', 'lint'], { npm_execpath: '/opt/npm-cli.js' }, 'win32'), {
    command: process.execPath,
    args: ['/opt/npm-cli.js', 'run', 'lint'],
  });
  assert.deepEqual(
    npmCommand(['run', 'lint'], { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }, 'win32'),
    {
      command: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/c', 'npm', 'run', 'lint'],
    },
  );
});

void test('check-changed --files stays completely silent on formatted file and reports format errors', (t) => {
  const root = path.resolve(import.meta.dirname, '..');
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'atlas-fmt-check-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  const env = { ...process.env, CI: '', VERBOSE: '' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
    delete env[key];
  }

  execFileSync('git', ['init', '-q'], { cwd, env });
  symlinkSync(path.join(root, 'node_modules'), path.join(cwd, 'node_modules'), 'junction');
  for (const file of [
    '.oxfmtrc.json',
    'package.json',
    'scripts/check-base.mjs',
    'scripts/check-changed.mjs',
    'scripts/check-files.mjs',
    'scripts/quality/history.mjs',
  ]) {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    cpSync(path.join(root, file), path.join(cwd, file));
  }

  const clean = spawnSync(
    process.execPath,
    ['scripts/check-changed.mjs', '--files', 'package.json'],
    { cwd, env, encoding: 'utf8' },
  );

  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, '');
  assert.equal(clean.stderr, '');

  writeFileSync(path.join(cwd, 'bad.json'), '{"unformatted":   [1,2,  3] }\n');
  const dirty = spawnSync(process.execPath, ['scripts/check-changed.mjs', '--files', 'bad.json'], {
    cwd,
    env,
    encoding: 'utf8',
  });

  assert.equal(dirty.status, 1);
  assert.notEqual((dirty.stdout + dirty.stderr).trim(), '');
});
