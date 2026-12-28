import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { controls } from './controls.mjs';
import { isWithin, snapshotSources } from './input.mjs';
import { scanners } from './scanners.mjs';

const defaultReports = ['knip', 'jscpd', 'doctor'];
const reports = { ...scanners, controls };

function externalDirectory(root, location) {
  const directory = realpathSync(location);
  if (isWithin(root, directory))
    throw new Error(`Expected a directory outside the repository: ${location}`);
  return directory;
}

function toolDirectory(root, variable) {
  const location = process.env[variable];
  if (!location) throw new Error(`Set ${variable} to the pinned tool installation directory.`);
  return externalDirectory(root, location);
}

function parseCommand([name, flag, output, ...extra]) {
  const invalidCommand =
    (!Object.hasOwn(reports, name) && name !== 'all') ||
    flag !== '--out' ||
    !output ||
    extra.length > 0;
  if (invalidCommand) {
    throw new Error(
      'Usage: node scripts/quality/report.mjs <all|knip|jscpd|doctor|mutation|controls> --out <directory>',
    );
  }
  return { name, output };
}

function main(args) {
  const { name, output } = parseCommand(args);
  const root = realpathSync(process.cwd());
  const selected = name === 'all' ? defaultReports : [name];
  const directory = path.resolve(output);
  const snapshot = mkdtempSync(
    path.join(externalDirectory(root, os.tmpdir()), 'atlas-quality-scan-'),
  );

  try {
    const input = snapshotSources(root, snapshot);

    mkdirSync(directory, { recursive: true });

    for (const scanner of selected) {
      const variable = scanner === 'doctor' ? 'QUALITY_DOCTOR_DIR' : 'QUALITY_TOOLS_DIR';
      const location = toolDirectory(root, variable);
      const doctorLocation =
        scanner === 'controls' ? toolDirectory(root, 'QUALITY_DOCTOR_DIR') : undefined;
      const started = performance.now();
      const data = reports[scanner](snapshot, location, root, doctorLocation);
      const report = { input, elapsedSeconds: (performance.now() - started) / 1000, ...data };
      const file = path.join(directory, `${scanner}.json`);

      writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
      console.log(`${scanner} (${report.elapsedSeconds.toFixed(2)} s) ${file}`);
    }
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
