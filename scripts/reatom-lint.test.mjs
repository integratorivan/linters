import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createLintSuite } from './lint/oxlint-test-fixture.mjs';

const root = path.resolve(import.meta.dirname, '..');
const fixture = mkdtempSync(path.join(tmpdir(), 'atlas-reatom-lint-'));
const frontend = 'apps/web/src/state';
const namingRule = '@reatom(unit-naming-rule)';
const asyncRule = '@reatom(async-rule)';
const restrictedImports = 'eslint(no-restricted-imports)';
const reactHooksRule = '@reatom(react-hooks)';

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
mkdirSync(path.join(fixture, 'packages/demos/src/kit/motion'), { recursive: true });
cpSync(
  path.join(fixture, 'apps/web/package.json'),
  path.join(fixture, 'packages/demos/package.json'),
);

const upstreamConfig = 'upstream.oxlintrc.json';
writeFileSync(
  path.join(fixture, upstreamConfig),
  JSON.stringify({
    jsPlugins: [{ name: '@reatom', specifier: '@reatom/eslint-plugin' }],
    rules: {
      '@reatom/unit-naming-rule': 'error',
      '@reatom/async-rule': 'error',
      '@reatom/schedule-import-rule': 'error',
    },
  }),
);

after(() => rmSync(fixture, { recursive: true, force: true }));

const suite = createLintSuite(fixture);
const queue = (file, source, args = []) => suite.enqueue(file, source, { args, exactPath: true });

function assertDiagnostics(diagnostics, expected) {
  assert.deepEqual(
    diagnostics.map(({ code, labels }) => [code, labels[0].span.line]).sort(),
    expected.sort(),
  );
}

const upstreamDiagnostics = queue(
  `${frontend}/upstream.ts`,
  `import { action, atom, wrap } from '@reatom/core';
export const missing = atom(0);
export const modern = action(async () => { await wrap(fetch('/')); }, 'modern');
export const obsolete = action(async (ctx) => { await ctx.schedule(() => fetch('/')); }, 'obsolete');
`,
  ['-c', upstreamConfig],
);

void test('Oxlint runs upstream namespaced rules, whose async contract still expects ctx.schedule', () => {
  const diagnostics = upstreamDiagnostics();

  assertDiagnostics(diagnostics, [
    [namingRule, 2],
    [asyncRule, 3],
    ['@reatom(schedule-import-rule)', 4],
  ]);
  assert.match(diagnostics.find(({ code }) => code === asyncRule).message, /ctx\.schedule/);
});

const namesDiagnostics = queue(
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

void test('frontend names are explicit and checked against the binding or factory domain', () => {
  assertDiagnostics(namesDiagnostics(), [
    [namingRule, 5],
    [namingRule, 7],
    [namingRule, 9],
    [namingRule, 10],
    [namingRule, 11],
    [namingRule, 25],
  ]);
});

const awaitsDiagnostics = queue(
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

void test('Reatom v1001 wraps the promise rather than the function producing it', () => {
  const diagnostics = awaitsDiagnostics();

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

const namedDiagnostics = queue(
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

void test('named async operations cannot skip frame restoration by moving outside the factory call', () => {
  assertDiagnostics(namedDiagnostics(), [
    [asyncRule, 5],
    [asyncRule, 7],
  ]);
});

const cleanupDiagnostics = queue(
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

void test('async action cleanup resets the data atom, including when passed as a callback', () => {
  const rule = '@reatom(action-data-reset)';

  assertDiagnostics(cleanupDiagnostics(), [
    [rule, 9],
    [rule, 10],
  ]);
});

const subscriptionDiagnostics = queue(
  `${frontend}/subscription.ts`,
  `import { reatomComponent, useAtom as read, useAction } from '@reatom/react';
import { useWrap as bind } from '@reatom/react/dist/index.js';
import { useFrame as frame } from '@reatom/npm-react';

export { reatomComponent, read, useAction, bind, frame };
`,
);

void test('Reatom React rejects named hook imports, including aliases and React entrypoint subpaths', () => {
  const diagnostics = subscriptionDiagnostics();

  assertDiagnostics(
    diagnostics,
    [1, 1, 2, 3].map((line) => [reactHooksRule, line]),
  );
  assert.match(diagnostics.find(({ message }) => message.includes('useAction')).message, /wrap/);
});

const reactBarrelDiagnostics = queue(
  `${frontend}/react-barrel.ts`,
  `export { 'useAction' as bind, reatomComponent } from '@reatom/react';
export * from '@reatom/react/dist/index.js';
export * as bindings from '@reatom/npm-react';
export type { useAtom as AtomHook } from '@reatom/react/types';
export type * from '@reatom/react/type-exports';
`,
);

void test('Reatom React rejects hook and wildcard re-exports', () => {
  assertDiagnostics(
    reactBarrelDiagnostics(),
    [1, 2, 3].map((line) => [reactHooksRule, line]),
  );
});

const dynamicReactDiagnostics = queue(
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

void test('Reatom React checks dynamic imports and require before hook aliases escape', () => {
  assertDiagnostics(
    dynamicReactDiagnostics(),
    [1, 2, 4, 6, 7, 9, 13].map((line) => [reactHooksRule, line]),
  );
});

const otherHooksDiagnostics = queue(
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

void test('Reatom React leaves types, non-hook exports and imports from other libraries available', () => {
  assertDiagnostics(otherHooksDiagnostics(), []);
});

const namespaceRenderDiagnostics = queue(
  `${frontend}/namespace-render.tsx`,
  `import * as bindings from '@reatom/react';

export const read = bindings.useAtom;
export const { useAction: run } = bindings;
`,
);

void test('a namespace import exposes Reatom hooks', () => {
  assertDiagnostics(namespaceRenderDiagnostics(), [[reactHooksRule, 1]]);
});

const dependenciesDiagnostics = queue(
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

void test('legacy server and form state are rejected without restricting routing or virtualization', () => {
  const diagnostics = dependenciesDiagnostics();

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

const astroDiagnostics = queue(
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

void test('Oxlint enforces Reatom rules and the import ban in Astro frontmatter', () => {
  assertDiagnostics(astroDiagnostics(), [
    [restrictedImports, 3],
    [namingRule, 5],
    [asyncRule, 7],
    [reactHooksRule, 9],
  ]);
});

const fieldEditsDiagnostics = queue(
  `${frontend}/field-edits.tsx`,
  `import { atom, wrap } from '@reatom/core';
import { editNow } from '../lib/edit-now';

const text = atom('', 'text');
const checked = atom(false, 'checked');
const setText = wrap((value: string) => text.set(value));
const typeNow = editNow((value: string) => text.set(value));
const ScrollTextarea = (props: Record<string, unknown>) => <textarea {...props} />;

export const Fields = () => (
  <>
    <input value={text()} onChange={wrap((event) => text.set(event.target.value))} />
    <textarea value={text()} onChange={setText} />
    <input value={text()} onChange={(event) => setText(event.target.value)} />
    <ScrollTextarea value={text()} onChange={setText} />
    <input value={text()} onChange={(event) => typeNow(event.target.value)} />
    <input value={text()} onChange={editNow((event) => text.set(event.target.value))} />
    <input type="checkbox" value="on" onChange={wrap(() => checked.set(!checked()))} />
    <input defaultValue={text()} onChange={setText} />
  </>
);
`,
);

void test('controlled text fields and configured custom components take edits through editNow', () => {
  assertDiagnostics(
    fieldEditsDiagnostics().filter(({ code }) => code === '@reatom(field-edit-now)'),
    [
      ['@reatom(field-edit-now)', 12],
      ['@reatom(field-edit-now)', 13],
      ['@reatom(field-edit-now)', 14],
      ['@reatom(field-edit-now)', 15],
    ],
  );
});
