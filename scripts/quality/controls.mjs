import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { scanners } from './scanners.mjs';

const orphan = 'apps/api/src/quality-control-orphan.ts';
const copy = 'apps/api/src/quality-control-copy.ts';
const reactControl = 'apps/web/src/quality-control-list.tsx';
const cloneSource = `export function qualityPilotControl(values: readonly number[]) {
  const sorted = values.filter(Number.isFinite).toSorted((left, right) => left - right);
  const midpoint = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return { median: 0, range: 0, sampleCount: 0 };
  const first = sorted.at(0) ?? 0;
  const last = sorted.at(-1) ?? 0;
  const lower = sorted.at(midpoint - 1) ?? 0;
  const upper = sorted.at(midpoint) ?? 0;
  const median = sorted.length % 2 === 0 ? (lower + upper) / 2 : upper;
  return { median, range: last - first, sampleCount: sorted.length };
}
`;
const reactSource = `export function QualityPilotList({ rows }: { rows: string[] }) {
  return <ul>{rows.map((row, index) => <li key={index}>{row}</li>)}</ul>;
}
`;

function matchesControlPair(duplicate) {
  const names = [duplicate.firstFile, duplicate.secondFile].map((file) => path.basename(file.name));
  return names.includes(path.basename(orphan)) && names.includes(path.basename(copy));
}

function checkClone(cwd, prefix, root) {
  writeFileSync(path.join(cwd, orphan), cloneSource, { flag: 'wx' });
  writeFileSync(path.join(cwd, copy), cloneSource, { flag: 'wx' });

  const knip = scanners.knip(cwd, prefix, root);
  const unusedFiles = new Set(
    knip.report.issues.filter((issue) => issue.files.length > 0).map((issue) => issue.file),
  );
  if (!unusedFiles.has(orphan) || !unusedFiles.has(copy)) {
    throw new Error(
      `Knip missed a control file; unused files: ${JSON.stringify([...unusedFiles])}`,
    );
  }

  const jscpd = scanners.jscpd(cwd, prefix);
  const duplicate = jscpd.groups.logic.report.duplicates.find(matchesControlPair);
  if (!duplicate) throw new Error('jscpd missed the control clone');
  return { knip: { exitCode: knip.exitCode, files: [orphan, copy] }, jscpd: duplicate };
}

function checkReact(cwd, prefix) {
  writeFileSync(path.join(cwd, reactControl), reactSource, { flag: 'wx' });

  const { report } = scanners.doctor(cwd, prefix);
  const project = report.projects.find((entry) => path.basename(entry.directory) === 'web');
  const diagnostic = project?.diagnostics.find(
    (entry) =>
      entry.normalizedFilePath === 'src/quality-control-list.tsx' &&
      entry.rule === 'no-array-index-as-key',
  );
  if (!diagnostic) throw new Error('React Doctor missed the array-index key control');
  return diagnostic;
}

export function controls(cwd, prefix, root, doctorPrefix) {
  const clone = checkClone(cwd, prefix, root);
  const doctor = checkReact(cwd, doctorPrefix);
  return { ...clone, doctor };
}
