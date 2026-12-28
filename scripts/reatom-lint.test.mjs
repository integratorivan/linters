import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const fixture = mkdtempSync(path.join(tmpdir(), 'atlas-reatom-lint-'));
const frontend = 'apps/web/src/state';
const namingRule = '@reatom(unit-naming-rule)';
const asyncRule = '@reatom(async-rule)';
const restrictedImports = 'eslint(no-restricted-imports)';
const reactHooksRule = '@reatom(react-hooks)';
const trackedReadRule = 'atlas(reatom-tracked-read)';
const oxlint = path.join(root, 'node_modules/oxlint/bin/oxlint');

before(() => {
  for (const entry of ['.oxlintrc.json', 'scripts/lint']) {
    cpSync(path.join(root, entry), path.join(fixture, entry), { recursive: true });
  }

  symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'junction');
  mkdirSync(path.join(fixture, frontend), { recursive: true });
  writeFileSync(
    path.join(fixture, 'apps/web/package.json'),
    JSON.stringify({
      dependencies: {
        '@nanostores/query': '*',
        '@nanostores/react': '*',
        '@reatom/core': '*',
        '@reatom/npm-react': '*',
        '@reatom/react': '*',
        '@tanstack/react-form': '*',
        '@tanstack/react-query': '*',
        '@tanstack/react-router': '*',
        '@tanstack/react-virtual': '*',
        'external-hooks': '*',
        nanostores: '*',
        react: '*',
      },
    }),
  );
});

after(() => rmSync(fixture, { recursive: true, force: true }));

function lint(file, source, args = []) {
  const fixturePath = path.join(fixture, file);

  writeFileSync(fixturePath, source, { flag: 'wx' });

  const result = spawnSync(
    process.execPath,
    [oxlint, ...args, '--threads', '1', '-f', 'json', file],
    {
      cwd: fixture,
      encoding: 'utf8',
    },
  );

  assert.ifError(result.error);
  assert.ok([0, 1].includes(result.status), result.stderr);

  const report = JSON.parse(result.stdout);

  assert.equal(report.number_of_files, 1);
  assert.equal(result.status, Number(report.diagnostics.length > 0));

  return report.diagnostics;
}

function assertDiagnostics(diagnostics, expected) {
  assert.deepEqual(
    diagnostics.map(({ code, labels }) => [code, labels[0].span.line]).sort(),
    expected.sort(),
  );
}

void test('Oxlint runs upstream namespaced rules, whose async contract still expects ctx.schedule', () => {
  const config = 'upstream.oxlintrc.json';

  writeFileSync(
    path.join(fixture, config),
    JSON.stringify({
      jsPlugins: [{ name: '@reatom', specifier: '@reatom/eslint-plugin' }],
      rules: {
        '@reatom/unit-naming-rule': 'error',
        '@reatom/async-rule': 'error',
        '@reatom/schedule-import-rule': 'error',
      },
    }),
  );

  const diagnostics = lint(
    `${frontend}/upstream.ts`,
    `import { action, atom, wrap } from '@reatom/core';
export const missing = atom(0);
export const modern = action(async () => { await wrap(fetch('/')); }, 'modern');
export const obsolete = action(async (ctx) => { await ctx.schedule(() => fetch('/')); }, 'obsolete');
`,
    ['-c', config],
  );

  assertDiagnostics(diagnostics, [
    [namingRule, 2],
    [asyncRule, 3],
    ['@reatom(schedule-import-rule)', 4],
  ]);
  assert.match(diagnostics.find(({ code }) => code === asyncRule).message, /ctx\.schedule/);
});

void test('frontend names are explicit and checked against the binding or factory domain', () => {
  const diagnostics = lint(
    `${frontend}/names.ts`,
    `import { atom as state, computed, reatomNumber } from '@reatom/core';
import * as core from '@reatom/core';

export const plain = state(0, 'plain');
export const missing = state(0);

export const derived = computed(() => plain());

export const wrong = reatomNumber(0, 'other');
export const profile = state({ name: 'state data' });
export const namespaceMissing = core.atom(0);
export const namespaceNamed = core.atom(0, 'namespaceNamed');

export function reatomCounter() {
  const value = state(0, 'Counter.value');
  return value;
}

export function unrelated(state: (value: number) => number) {
  const local = state(0);
  return local;
}

export function createDraft() {
  return state(0);
}
`,
  );

  assertDiagnostics(diagnostics, [
    [namingRule, 5],
    [namingRule, 7],
    [namingRule, 9],
    [namingRule, 10],
    [namingRule, 11],
    [namingRule, 25],
  ]);
});

void test('Reatom v1001 wraps the promise rather than the function producing it', () => {
  const diagnostics = lint(
    `${frontend}/awaits.ts`,
    `import { action as command, wrap as resume, withCallHook } from '@reatom/core';
import * as core from '@reatom/core';

declare function load(): Promise<string>;

export const good = command(async () => { await (resume(load()) as Promise<string>); }, 'good');

export const deferred = core.action(async () => { await core.wrap(load)(); }, 'deferred');

export const missing = command(async () => { await load(); }, 'missing');

export const legacy = command(async (ctx) => { await ctx.schedule(load); }, 'legacy');

export const shadowed = command(async (resume) => { await resume(load()); }, 'shadowed');

export const extended = good.extend(withCallHook(async () => { await load(); }));

export async function ordinary() { await load(); }

export const nested = command(async () => {
  const loadLater = async () => { await load(); };

  await resume(loadLater());
}, 'nested');
`,
  );

  assertDiagnostics(diagnostics, [
    [asyncRule, 8],
    [asyncRule, 10],
    [asyncRule, 12],
    [asyncRule, 14],
    [asyncRule, 16],
  ]);
  assert.match(
    diagnostics.find(({ labels }) => labels[0].span.line === 12).message,
    /ctx\.schedule/,
  );
});

void test('named async operations cannot skip frame restoration by moving outside the factory call', () => {
  const diagnostics = lint(
    `${frontend}/named.ts`,
    `import { action, computed, wrap } from '@reatom/core';

declare function load(): Promise<string>;

async function readValue() { return await load(); }

const submitDraft = async () => { await load(); };

const safe = async () => { return await wrap(load()); };

export const value = computed(readValue, 'value');

export const submit = action(submitDraft, 'submit');

export const safeValue = computed(safe, 'safeValue');

export async function ordinary() { return await load(); }
`,
  );

  assertDiagnostics(diagnostics, [
    [asyncRule, 5],
    [asyncRule, 7],
  ]);
});

void test('async action cleanup resets the data atom, including when passed as a callback', () => {
  const diagnostics = lint(
    `${frontend}/cleanup.ts`,
    `import { action as command, computed, withAsyncData as withData } from '@reatom/core';

const load = command(async () => 1, 'load');

const read = load.extend(withData());

const derived = computed(async () => 1, 'derived').extend(withData());

read.reset();
export const clear = read.reset;
read.data.reset();
derived.reset();

export function independent(read) { read.reset(); }
`,
  );
  const rule = '@reatom(action-data-reset)';

  assertDiagnostics(diagnostics, [
    [rule, 9],
    [rule, 10],
  ]);
});

void test('Reatom React rejects named hook imports, including aliases and React entrypoint subpaths', () => {
  const diagnostics = lint(
    `${frontend}/subscription.ts`,
    `import { reatomComponent, useAtom as read, useAction } from '@reatom/react';
import { useWrap as bind } from '@reatom/react/dist/index.js';
import { useFrame as frame } from '@reatom/npm-react';

export { reatomComponent, read, useAction, bind, frame };
`,
  );

  assertDiagnostics(
    diagnostics,
    [1, 1, 2, 3].map((line) => [reactHooksRule, line]),
  );
  assert.match(diagnostics.find(({ message }) => message.includes('useAction')).message, /wrap/);
});

void test('Reatom React rejects hook and wildcard re-exports', () => {
  const diagnostics = lint(
    `${frontend}/react-barrel.ts`,
    `export { 'useAction' as bind, reatomComponent } from '@reatom/react';
export * from '@reatom/react/dist/index.js';
export * as bindings from '@reatom/npm-react';
export type { useAtom as AtomHook } from '@reatom/react/types';
export type * from '@reatom/react/type-exports';
`,
  );

  assertDiagnostics(
    diagnostics,
    [1, 2, 3].map((line) => [reactHooksRule, line]),
  );
});

void test('Reatom React checks dynamic imports and require before hook aliases escape', () => {
  const diagnostics = lint(
    `${frontend}/dynamic-react.ts`,
    `const { useAtom: read } = await import('@reatom/react');
const { reatomContext, ...bindings } = await import('@reatom/react');
const { reatomComponent } = await import('@reatom/react');
const bind = (await import('@reatom/react'))['useWrap'];
const context = (await import('@reatom/react')).reatomContext;
const { ['useAction']: action } = require('@reatom/npm-react');
export const module = await import('@reatom/react');

import bindingsCjs = require('@reatom/react');

export { read, reatomContext, bindings, reatomComponent, bind, context, action, bindingsCjs };

export const deferred = import(\`@reatom/react\`).then(({ useAtom }) => useAtom);
`,
  );

  assertDiagnostics(
    diagnostics,
    [1, 2, 4, 6, 7, 9, 13].map((line) => [reactHooksRule, line]),
  );
});

void test('Reatom React leaves types, non-hook exports and imports from other libraries available', () => {
  const diagnostics = lint(
    `${frontend}/other-hooks.ts`,
    `import { type useAtom as AtomHook, reatomComponent as useComponent } from '@reatom/react';
import type * as ReatomReact from '@reatom/react/types';
import { useId, useMemo, useRef } from 'react';
import { useAction, useFrame, useAtom } from 'external-hooks';

export { bindField as useField } from '@reatom/react';
export { useAction, useFrame, useAtom, useComponent, useId, useMemo, useRef };
export type { AtomHook, ReatomReact };

export function load(require: (name: string) => string) { return require('@reatom/react'); }
`,
  );

  assertDiagnostics(diagnostics, []);
});

void test('plain dialogs and copy buttons report reads from memoized and direct models', () => {
  const diagnostics = lint(
    `${frontend}/plain-interactions.tsx`,
    `import { useMemo as memoize } from 'react';
import { createClosingDialogModel } from '../components/ui/dialog.model';
import * as clipboard from '../components/ui/copy-feedback.model';

export function AccessDialog() {
  const closing = memoize(() => createClosingDialogModel(), []);
  return <dialog open={closing.open()} />;
}

export function RevokeDialog() {
  const closing = memoize(() => { return createClosingDialogModel(); }, []);
  return <dialog open={closing.open()} />;
}

export function PrioritySettingsDialog() {
  const closing = createClosingDialogModel();
  return <dialog open={closing.open()} />;
}

export function CopyButton() {
  const feedback = memoize(() => clipboard.createCopyFeedbackModel(), []);
  return <button aria-pressed={feedback['copied']()}>Copy</button>;
}
`,
  );

  assertDiagnostics(
    diagnostics,
    [7, 12, 17, 22].map((line) => [trackedReadRule, line]),
  );
  assert.match(
    diagnostics.find(({ labels }) => labels[0].span.line === 22).message,
    /copied.*reatomComponent/,
  );
});

void test('plain React also reports a read when useMemo receives the factory itself', () => {
  const diagnostics = lint(
    `${frontend}/memoized-feedback.tsx`,
    `import { useMemo } from 'react';
import { createCopyFeedbackModel } from '../components/ui/copy-feedback.model';

export function CopyButton() {
  const feedback = useMemo(createCopyFeedbackModel, []);
  return <button aria-pressed={feedback.copied()}>Copy</button>;
}
`,
  );

  assertDiagnostics(diagnostics, [
    ['react(use-memo)', 5],
    [trackedReadRule, 6],
  ]);
});

void test('motion consumers track media preference through the kit and direct imports', () => {
  const directory = 'packages/demos/src/kit/motion';

  mkdirSync(path.join(fixture, directory), { recursive: true });
  cpSync(
    path.join(fixture, 'apps/web/package.json'),
    path.join(fixture, 'packages/demos/package.json'),
  );

  const diagnostics = lint(
    `${directory}/motion.tsx`,
    `import { reatomComponent } from '@reatom/react';
import { useReducedMotion } from '../reduced-motion';
import { useReducedMotion as readPreference } from '..';

export function Follow() { return <div hidden={useReducedMotion()} />; }

export function States() { return <span hidden={readPreference()} />; }

export const Tracked = reatomComponent(() => <div hidden={useReducedMotion()} />);
`,
  );

  assertDiagnostics(diagnostics, [
    [trackedReadRule, 5],
    [trackedReadRule, 7],
  ]);
});

void test('tracked reads accept inline and separate Reatom renders and ignore unrelated bindings', () => {
  const diagnostics = lint(
    `${frontend}/tracked-renders.tsx`,
    `import { reatomComponent as track, reatomFactoryComponent as factory } from '@reatom/react';
import { useMemo, useRef } from 'react';
import { createClosingDialogModel as createClosing } from '@/src/components/ui/dialog.model.ts';
import { createCopyFeedbackModel as createFeedback } from '../components/ui/copy-feedback.model';
import * as virtual from '../components/virtual/virtual-list';
import { createCopyFeedbackModel } from 'external-hooks';
import { createClosingDialogModel as unrelated } from './dialog.model';

export const Inline = track(() => {
  const closing = useMemo(() => createClosing(), []);
  return <dialog open={closing.open()} />;
});

export const Tracked = track(Separate);

function Separate() {
  const feedback = useMemo(() => createFeedback(), []);
  return <button>{feedback.copied()}</button>;
}

export const InlineFactory = factory(() => {
  const feedback = createFeedback();
  return () => <button>{feedback.copied()}</button>;
});

declare const adapter: Parameters<typeof virtual.readElementVirtualList>[0];
declare const options: Parameters<typeof virtual.readElementVirtualList>[1];

const FactoryRender = () => <div>{virtual['readElementVirtualList'](adapter, options).rows.length}</div>;

export const Factory = factory(() => FactoryRender);

export const FactoryWithBlock = factory(init);

function init() {
  const feedback = createFeedback();

  const Render = () => <button>{feedback.copied()}</button>;

  return Render;
}

export function Independent() {
  const ref = useRef(null);
  const feedback = useMemo(() => createCopyFeedbackModel(), []);
  return <button ref={ref}>{feedback.copied()}</button>;
}

export function Shadowed({ createFeedback }: { createFeedback: () => { copied: () => boolean } }) {
  const feedback = useMemo(() => createFeedback(), [createFeedback]);
  return <button>{feedback.copied()}</button>;
}

export function ShadowedMemo({ useMemo }: { useMemo: (factory: typeof createFeedback, deps: []) => { copied: () => boolean } }) {
  const feedback = useMemo(() => createFeedback(), []);
  return <button>{feedback.copied()}</button>;
}

export function RenderlessModel() { return { copied: createFeedback().copied() }; }

export function SameFilename() {
  const closing = unrelated();
  return <dialog open={closing.open()} />;
}

export function EventOnly() {
  const feedback = useMemo(() => createFeedback(), []);
  const closing = useMemo(() => createClosing(), []);
  return <dialog onClose={() => closing.close()}><button onClick={() => { if (!feedback.copied()) feedback.copy('link'); }}>Copy</button></dialog>;
}
`,
  );

  assertDiagnostics(diagnostics, []);
});

void test('a namespace import exposes Reatom hooks even when the wrapper itself is tracked', () => {
  const diagnostics = lint(
    `${frontend}/namespace-render.tsx`,
    `import * as bindings from '@reatom/react';
import { createCopyFeedbackModel } from '../components/ui/copy-feedback.model';

function View() { return <button>{createCopyFeedbackModel().copied()}</button>; }

export const Tracked = bindings.reatomComponent(View);

export const read = bindings.useAtom;
export const { useAction: run } = bindings;
`,
  );

  assertDiagnostics(diagnostics, [[reactHooksRule, 1]]);
});

void test('a discarded, shadowed or bypassed wrapper does not subscribe the plain render', () => {
  const diagnostics = lint(
    `${frontend}/untracked-renders.tsx`,
    `import { reatomComponent as track, reatomFactoryComponent as factory } from '@reatom/react';
import { readElementVirtualList as virtualList } from '@/src/components/virtual/virtual-list';
import { createCopyFeedbackModel } from '../components/ui/copy-feedback.model';
import * as virtual from '../components/virtual/virtual-list';

const feedback = createCopyFeedbackModel();

function Discarded() { return <div>{feedback.copied()}</div>; }

track(Discarded);

export const DiscardedView = () => <Discarded />;

function Bypassed() { return <div>{feedback.copied()}</div>; }

export const Wrapped = factory(() => Bypassed);

export const Direct = () => <Bypassed />;

function Other() { return <div />; }

export const Unrelated = track(Other);

declare const adapter: Parameters<typeof virtualList>[0];
declare const options: Parameters<typeof virtualList>[1];

export function WrongOwner() { return <div>{virtualList(adapter, options).rows.length}</div>; }

function PreviewBody() { return <button>{feedback.copied()}</button>; }

function buildPreview(factory: <T>(init: () => T) => T) {
  return factory(() => PreviewBody);
}

const Preview = buildPreview((init) => init());

export const PreviewScreen = () => <Preview />;

function Headless() { feedback.copied(); return null; }

export const Screen = () => <Headless />;

function ComponentRender() { return <button>{feedback.copied()}</button>; }

export const TrackedComponent = track(ComponentRender);

export const PlainComponent = () => <ComponentRender />;

export const VirtualRows = () => <div>{virtual['readElementVirtualList'](adapter, options).rows.length}</div>;
`,
  );

  assertDiagnostics(
    diagnostics,
    [8, 14, 27, 29, 39, 43, 49].map((line) => [trackedReadRule, line]),
  );
});

void test('a mutation adapter is rejected while named Reatom commands are accepted', () => {
  const diagnostics = lint(
    `${frontend}/command.ts`,
    `export function commands(save: () => Promise<void>) {
  return { save, submit: () => { void save(); } };
}

export function adapter(mutate: () => void, run: () => Promise<void>) {
  return { mutate, ['mutateAsync']: run };
}
`,
  );

  assertDiagnostics(diagnostics, [['atlas(no-query-mutation-adapter)', 6]]);
});

void test('legacy server and form state are rejected without restricting routing or virtualization', () => {
  const diagnostics = lint(
    `${frontend}/dependencies.mjs`,
    `import 'nanostores';

export * from '@nanostores/react/internal';

void import('@nanostores/query');

import { useReducer as reducer } from 'react';
import '@reatom/core';
import '@reatom/react';
import '@tanstack/react-query';

void import('@tanstack/react-form');

import '@tanstack/react-router';
import '@tanstack/react-virtual';

void reducer;
`,
  );

  assertDiagnostics(diagnostics, [
    [restrictedImports, 1],
    [restrictedImports, 3],
    [restrictedImports, 5],
    [restrictedImports, 7],
    [restrictedImports, 10],
    [restrictedImports, 12],
  ]);
  assert.match(diagnostics.find(({ labels }) => labels[0].span.line === 7).help, /@reatom\/react/);
});

void test('Oxlint enforces Reatom rules and the import ban in Astro frontmatter', () => {
  const diagnostics = lint(
    `${frontend}/page.astro`,
    `---
import { action, atom } from '@reatom/core';
import 'nanostores';

const count = atom(0);

const load = action(async () => { await fetch('/'); }, 'load');

export { useAction as bind } from '@reatom/react';
---
<button onclick={load}>{count()}</button>
`,
  );

  assertDiagnostics(diagnostics, [
    [restrictedImports, 3],
    [namingRule, 5],
    [asyncRule, 7],
    [reactHooksRule, 9],
  ]);
});

void test('controlled text fields take their edits through editNow, not a plain wrap', () => {
  const diagnostics = lint(
    `${frontend}/field-edits.tsx`,
    `import { atom, wrap } from '@reatom/core';
import { editNow } from '../lib/edit-now';

const text = atom('', 'text');
const checked = atom(false, 'checked');
const setText = wrap((value: string) => text.set(value));
const typeNow = editNow((value: string) => text.set(value));

export const Fields = () => (
  <>
    <input value={text()} onChange={wrap((event) => text.set(event.target.value))} />
    <textarea value={text()} onChange={setText} />
    <input value={text()} onChange={(event) => setText(event.target.value)} />
    <input value={text()} onChange={(event) => typeNow(event.target.value)} />
    <input value={text()} onChange={editNow((event) => text.set(event.target.value))} />
    <input type="checkbox" value="on" onChange={wrap(() => checked.set(!checked()))} />
    <input defaultValue={text()} onChange={setText} />
  </>
);
`,
  ).filter(({ code }) => code === '@reatom(field-edit-now)');

  assertDiagnostics(diagnostics, [
    ['@reatom(field-edit-now)', 11],
    ['@reatom(field-edit-now)', 12],
    ['@reatom(field-edit-now)', 13],
  ]);
});
