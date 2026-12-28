import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tools = {
  knip: ['knip', '6.48.0', 'bin/knip.js'],
  jscpd: ['jscpd', '5.4.3', 'run-jscpd.js'],
  doctor: ['react-doctor', '0.9.23', 'bin/react-doctor.js'],
  mutation: ['@stryker-mutator/core', '10.1.1', 'bin/stryker.js'],
  tsx: ['tsx', '4.23.15', 'dist/loader.mjs'],
};
const inheritedEnvironment = /^(?:PATH|PATHEXT|SystemRoot|WINDIR|ComSpec)$/i;
const reactProjects = ['apps/web', 'apps/landing', 'packages/demos'];
const cloneFormats = {
  logic: 'typescript,javascript',
  components: 'tsx,jsx',
  styles: 'css',
};

function toolEntry(name, prefix) {
  const [pkg, version, entry] = tools[name];
  const directory = path.join(prefix, 'node_modules', pkg);
  const manifest = readJson(path.join(directory, 'package.json'));
  if (manifest.name !== pkg || manifest.version !== version) {
    throw new Error(`Expected ${pkg}@${version} at ${prefix}`);
  }
  return path.join(directory, entry);
}

function runTool(name, prefix, cwd, args, statuses = [0]) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => inheritedEnvironment.test(key)),
  );
  const result = spawnSync(process.execPath, [toolEntry(name, prefix), ...args], {
    cwd,
    env: {
      ...env,
      CI: 'true',
      DO_NOT_TRACK: '1',
      NO_COLOR: '1',
      TEMP: cwd,
      TMP: cwd,
      TMPDIR: cwd,
    },
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 180_000,
  });
  if (result.error) throw result.error;
  if (!statuses.includes(result.status)) {
    throw new Error(
      `${name} exited with ${result.status ?? result.signal}\n${result.stderr || result.stdout}`,
    );
  }
  return result;
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read JSON from ${file}`, { cause: error });
  }
}

function stdoutJson(name, result) {
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`${name} produced no valid JSON (exit ${result.status})\n${result.stderr}`, {
      cause: error,
    });
  }
}

function readKnip(cwd, prefix) {
  const args = ['--config', 'knip.config.mjs', '--no-progress', '--reporter', 'json'];
  const result = runTool('knip', prefix, cwd, args, [0, 1]);
  const report = stdoutJson('Knip', result);
  if (!Array.isArray(report.issues)) {
    throw new Error(`Incomplete Knip report\n${result.stderr}`);
  }
  return { exitCode: result.status, messages: result.stderr.trim(), report };
}

function knip(cwd, prefix, root) {
  const modules = path.join(cwd, 'node_modules');

  symlinkSync(realpathSync(path.join(root, 'node_modules')), modules, 'junction');

  try {
    return readKnip(cwd, prefix);
  } finally {
    unlinkSync(modules);
  }
}

function jscpd(cwd, prefix) {
  const groups = {};

  for (const [group, formats] of Object.entries(cloneFormats)) {
    const started = performance.now();

    runTool('jscpd', prefix, cwd, [
      'apps',
      'packages',
      'scripts',
      'deploy',
      '--config',
      '.jscpd.json',
      '--format',
      formats,
      '--reporters',
      'json,silent',
      '--output',
      '.clone-reports',
      '--report-name',
      group,
      '--fail-on-empty',
    ]);

    const report = readJson(path.join(cwd, '.clone-reports', `${group}.json`));
    if (!Array.isArray(report.duplicates) || !(report.statistics?.total?.sources > 0)) {
      throw new Error(`Incomplete jscpd report for ${group}`);
    }

    groups[group] = { elapsedSeconds: (performance.now() - started) / 1000, report };
  }

  return { groups };
}

function hasCompleteProject(report, cwd, directory) {
  return report.projects.some((project) => {
    const projectPath = path.relative(cwd, path.resolve(cwd, project.directory));
    return project.complete && projectPath === path.normalize(directory);
  });
}

function doctor(cwd, prefix) {
  const result = runTool('doctor', prefix, cwd, [
    '.',
    '--project',
    reactProjects.join(','),
    '--yes',
    '--no-telemetry',
    '--no-supply-chain',
    '--no-cache',
    '--blocking',
    'none',
    '--json',
  ]);
  const report = stdoutJson('React Doctor', result);
  const validReport =
    report.ok &&
    Array.isArray(report.diagnostics) &&
    report.projects?.length === reactProjects.length;
  if (!validReport) {
    throw new Error(`Incomplete React Doctor report\n${result.stderr}`);
  }

  const completeScan =
    !report.skippedProjects?.length &&
    reactProjects.every((project) => hasCompleteProject(report, cwd, project));
  if (!completeScan) {
    throw new Error(`React Doctor did not complete every requested workspace\n${result.stderr}`);
  }
  return { report };
}

function mutation(cwd, prefix) {
  const loader = pathToFileURL(toolEntry('tsx', prefix)).href;

  writeFileSync(path.join(cwd, 'register-tsx.mjs'), `import ${JSON.stringify(loader)};\n`);
  runTool('mutation', prefix, cwd, ['run', 'scripts/quality/stryker.config.json']);

  const report = readJson(path.join(cwd, 'mutation.json'));
  const file = 'apps/api/src/work/timer-rules.ts';
  if (Object.keys(report.files ?? {}).length !== 1 || !report.files?.[file]?.mutants?.length) {
    throw new Error(`Expected mutation results for ${file} only`);
  }
  return { report };
}

export const scanners = { knip, jscpd, doctor, mutation };
