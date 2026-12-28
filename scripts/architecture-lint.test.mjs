import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createLintSuite } from './lint/oxlint-test-fixture.mjs';

const root = path.resolve(import.meta.dirname, '..');
const fixture = mkdtempSync(path.join(tmpdir(), 'atlas-architecture-'));

symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'junction');

for (const file of [
  '.oxlintrc.json',
  'package.json',
  'scripts/lint',
  'scripts/quality/complexity.json',
  'apps/web/package.json',
  'apps/api/package.json',
  'apps/landing/package.json',
  'packages/demos/package.json',
])
  cpSync(path.join(root, file), path.join(fixture, file), { recursive: true });

writeFileSync(
  path.join(fixture, 'tsconfig.json'),
  JSON.stringify({
    compilerOptions: {
      strict: true,
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      jsx: 'react-jsx',
    },
    include: ['apps/**/*'],
  }),
);
after(() => rmSync(fixture, { recursive: true, force: true }));

const exactPathPattern =
  /^apps\/api\/src\/(?:(?:audit|notifications)\/store\.ts|(?:company|roles)\/(?:routes|operations)\.ts|db\/(?:transaction|listener)\.ts|migrations\/runner\.ts|app-commands\.ts)$/u;

const suite = createLintSuite(fixture);

function queue(file, source, args = []) {
  return suite.enqueue(file, source, { args, exactPath: exactPathPattern.test(file) });
}

function queueCodes(file, source, args = []) {
  const read = queue(file, source, args);
  return () => read().map((item) => item.code);
}

function queueRule(file, rule, cases) {
  return cases.map(([source, count]) => ({
    file,
    rule,
    source,
    count,
    read: queue(file, source),
  }));
}

function assertQueuedRules(checks) {
  for (const { file, rule, source, count, read } of checks) {
    assert.equal(
      read().filter((item) => item.code === `atlas(${rule})`).length,
      count,
      `${file}: ${source}`,
    );
  }
}

const uiTransportChecks = [
  ...[
    'components/probe.tsx',
    'feedback/probe.tsx',
    'pages/probe/probe.tsx',
    'components/probe.ts',
  ].flatMap((file) => {
    const target = `apps/web/src/${file}`;
    return [
      ...queueRule(
        target,
        'web-layers',
        [
          "void fetch('/api');",
          'const request = globalThis.fetch; void request;',
          'const { fetch: request } = window; void request;',
          'new XMLHttpRequest();',
          "new WebSocket('ws://example.test');",
          "import { request } from '@/src/api/client'; void request;",
          "export * from '@/src/api/client';",
          'void import(`@/src/api/client`);',
          "const client = require('@/src/api/client'); void client;",
          "import client = require('@/src/api/client'); void client;",
          "import client from 'axios'; void client;",
        ].map((source) => [source, 1]),
      ),
      ...queueRule(
        target,
        'web-layers',
        [
          'export function read(fetch, window) { fetch(); window.fetch(); }',
          'const model = { fetch() {} }; model.fetch();',
          "import type { Request } from '@/src/api/client'; export type Input = Request;",
          'export function accept(socket: WebSocket) { return socket; }',
        ].map((source) => [source, 0]),
      ),
    ];
  }),
  ...queueRule('apps/web/src/pages/probe/probe.model.ts', 'web-layers', [
    ["import { request } from '@/src/api/client'; void request;", 0],
  ]),
  ...queueRule('apps/web/src/api/probe.ts', 'web-layers', [["void fetch('/api');", 0]]),
];

void test('all UI locations reject transport references, imports and aliases', () => {
  assertQueuedRules(uiTransportChecks);
});

const domainChecks = ['api', 'web'].flatMap((app) => {
  const file = `apps/${app}/src/domain/probe.ts`;
  return [
    ...queueRule(
      file,
      'domain-boundary',
      [
        "import type { FastifyInstance } from 'fastify'; export type Server = FastifyInstance;",
        "export * from '@reatom/core';",
        "void import('pg');",
        "const fs = require('node:fs'); void fs;",
        "import infra = require('../db/client'); void infra;",
        "export type Pool = import('pg').Pool;",
        "import '../domain/../pages/hidden';",
        "void fetch('/api');",
        "globalThis.localStorage.getItem('key');",
        'const { fetch: request } = globalThis; void request;',
        'void document.title;',
        'void process.env;',
      ].map((source) => [source, 1]),
    ),
    ...queueRule(
      file,
      'domain-boundary',
      [
        "import { pure } from './pure'; void pure;",
        "import type { Task } from '@atlasfactory/api-contracts'; export type Item = Task;",
        "import { formatDuration } from '@atlasfactory/time-format'; void formatDuration;",
        'export function select(document) { return document.title; }',
        'export function request(fetch) { return fetch(); }',
        "export const example = { fetch: 'text', localStorage: 'text' };",
      ].map((source) => [source, 0]),
    ),
  ];
});

void test('both domains reject framework, infrastructure and ambient side effects', () => {
  assertQueuedRules(domainChecks);
});

const domainTestChecks = ['api', 'web'].flatMap((app) =>
  ['ts', 'mts', 'js', 'mjs'].flatMap((extension) =>
    queueRule(`apps/${app}/src/domain/probe.test.${extension}`, 'domain-boundary', [
      ["import assert from 'node:assert/strict'; assert.ok(true);", 0],
      ["import { readFileSync } from 'node:fs'; void readFileSync;", 1],
    ]),
  ),
);

void test('domain tests support TypeScript and native ESM Node test imports', () => {
  assertQueuedRules(domainTestChecks);
});

const publicEntrypointChecks = [
  ...queueRule(
    'apps/web/src/pages/probe/probe.ts',
    'public-entrypoints',
    [
      "import '@/src/workspace-team/directory-entry';",
      "export * from '../../workspace-team/directory-entry.ts';",
      "void import('../../workspace-team/directory-entry');",
      'void import(`../../workspace-team/directory-entry`);',
      "const internal = require('../../workspace-team/directory-entry'); void internal;",
      "import internal = require('../../workspace-team/directory-entry'); void internal;",
      "export type Internal = import('../../workspace-team/directory-entry').Internal;",
      "import type { Internal } from '../../workspace-team/directory-entry'; export type Value = Internal;",
      "import '../../workspace-team/../workspace-team/directory-entry';",
      "import '../future-feature/internal';",
    ].map((source) => [source, 1]),
  ),
  ...queueRule(
    'apps/web/src/pages/probe/probe.ts',
    'public-entrypoints',
    [
      "import '../../workspace-team';",
      "export * from '../../workspace-team/index.ts';",
      "void import('@/src/workspace-team/index');",
      "import './internal';",
      "import '../probe/internal';",
      "import '../../components/ui/button';",
      "export function load(require) { return require('../../workspace-team/directory-entry'); }",
    ].map((source) => [source, 0]),
  ),
  ...queueRule('apps/web/src/workspace-team/probe.ts', 'public-entrypoints', [
    ["import './directory-entry';", 0],
  ]),
];

void test('public entry points cover static, dynamic, type-only and normalized imports', () => {
  assertQueuedRules(publicEntrypointChecks);
});

void test('declared feature entry points resolve to actual source modules', () => {
  const entries = JSON.parse(
    readFileSync(path.join(root, 'scripts/lint/feature-entries.json'), 'utf8'),
  );
  const webSourceRoot = path.join(root, 'apps/web/src');
  const hasWebSources = existsSync(webSourceRoot);

  for (const [feature, names] of Object.entries(entries)) {
    assert.equal(new Set(names).size, names.length, feature);

    if (!hasWebSources) continue;

    for (const name of names) {
      const target = path.join(webSourceRoot, feature, name);
      const extensions = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

      assert.ok(
        extensions.some((extension) => existsSync(target + extension)),
        `${feature}/${name}`,
      );
    }
  }
});

const switchMissingSource =
  "export function label(state: 'idle' | 'loading') { switch (state) { case 'idle': return 'Ready'; default: return 'Busy'; } }";
const switchCompleteSource = switchMissingSource.replace('default:', "case 'loading': default:");
const switchMissingCheck = queueCodes('apps/web/src/lib/probe.ts', switchMissingSource, [
  '--type-aware',
]);
const switchCompleteCheck = queueCodes('apps/web/src/lib/probe.ts', switchCompleteSource, [
  '--type-aware',
]);

void test('switch default does not hide a missing union variant', () => {
  const code = 'typescript(switch-exhaustiveness-check)';

  assert.ok(switchMissingCheck().includes(code));
  assert.ok(!switchCompleteCheck().includes(code));
});

const complexityBranches = (count) =>
  `export function read(value) { ${Array.from({ length: count }, (_, i) => `if (value === ${i}) return ${i};`).join(' ')} return -1; }`;
const complexityNested = (count) =>
  `export function deep(value) { ${'if (value) {'.repeat(count)} return 1; ${'}'.repeat(count)} return 0; }`;
const complexityConfigs = [
  [],
  ['--disable-nested-config', '-c', 'scripts/quality/complexity.json'],
];
const complexityChecks = ['api', 'web'].flatMap((app) => {
  const file = `apps/${app}/src/lib/probe.ts`;
  return complexityConfigs.flatMap((args) => {
    const probes = [
      [complexityNested(4), 'eslint(max-depth)', false],
      [complexityNested(5), 'eslint(max-depth)', true],
      [complexityBranches(15), 'sonarjs(cognitive-complexity)', false],
      [complexityBranches(16), 'sonarjs(cognitive-complexity)', true],
      [complexityBranches(19), 'eslint(complexity)', false],
      [complexityBranches(20), 'eslint(complexity)', true],
    ].map(([source, rule, rejected]) => ({
      app,
      rule,
      rejected,
      read: queue(file, source, args),
    }));
    const cases = Array.from({ length: 25 }, (_, i) => `case ${i}: return ${i};`).join(' ');
    const switchSource = `export function label(value) { switch (value) { ${cases} default: return -1; } }`;
    return [
      ...probes,
      {
        app,
        rule: 'eslint(complexity)',
        rejected: false,
        read: queue(file, switchSource, args),
      },
    ];
  });
});
const complexSnippet = `${complexityNested(5)}\n\n${complexityBranches(20)}`;
const nonComplexChecks = [
  'scripts/probe.mjs',
  'scripts/probe.test.mjs',
  'apps/web/test/probe.test.ts',
  'packages/demos/src/probe.tsx',
  'apps/landing/src/probe.ts',
].map((file) => [file, queueCodes(file, complexSnippet)]);

void test('mandatory complexity limits apply to API/web and standalone config without spreading globally', () => {
  for (const { app, rule, rejected, read } of complexityChecks) {
    assert.equal(
      read().some((item) => item.code === rule),
      rejected,
      `${app}: ${rule}`,
    );
  }

  for (const entry of nonComplexChecks) {
    const file = String(entry[0]);
    const codes = entry[1]();

    for (const rule of ['eslint(max-depth)', 'sonarjs(cognitive-complexity)', 'eslint(complexity)'])
      assert.ok(!codes.includes(rule), `${file}: ${rule}`);
  }
});

const txSource =
  "import type { Pool as Database } from 'pg'; export async function run(pool: Database) { const client = await pool.connect(); await client.query('BEGIN'); await client.query(`COMMIT`); await client.query({ text: 'ROLLBACK' }); }";
const txChecks = [
  ...queueRule('apps/api/src/company/store.ts', 'no-manual-transaction', [
    [txSource, 4],
    [
      "import type { Pool } from 'pg'; export async function save(pool: Pool) { await pool.query('SAVEPOINT write'); await pool.query('RELEASE SAVEPOINT write'); }",
      2,
    ],
    [
      "import { inTransaction } from '../db/transaction.js'; export const run = (pool) => inTransaction(pool, (client) => client.query('select 1'));",
      0,
    ],
    [
      "import { inTransaction } from '../db/transaction.js'; export const run = (pool) => inTransaction(pool, (client) => client.query('ROLLBACK'));",
      1,
    ],
  ]),
  ...queueRule('apps/api/src/db/transaction.ts', 'no-manual-transaction', [[txSource, 0]]),
  ...queueRule('apps/api/src/db/listener.ts', 'no-manual-transaction', [[txSource, 0]]),
  ...queueRule('apps/api/src/migrations/runner.ts', 'no-manual-transaction', [[txSource, 0]]),
  ...queueRule('apps/api/src/mcp/routes.ts', 'no-manual-transaction', [
    ['export function run(server, transport) { return server.connect(transport); }', 0],
  ]),
];

void test('PostgreSQL transactions belong to DB owners and aliases remain PostgreSQL', () => {
  assertQueuedRules(txChecks);
});

const awaitAssertionChecks = queueRule('apps/api/src/board/read.ts', 'no-await-assertion', [
  ['export async function read(repo) { return (await repo.read())!; }', 1],
  [
    'export async function read(repo) { const value = await repo.read(); if (!value) return null; return value; }',
    0,
  ],
]);

void test('nullable await must be narrowed explicitly', () => {
  assertQueuedRules(awaitAssertionChecks);
});

const apiLayerChecks = [
  ...queueRule('apps/api/src/work-analytics/routes.ts', 'api-layers', [
    ["import { Error } from './store.js'; void Error;", 1],
    ["export * from './store.js';", 1],
    ["void import('./store.js');", 1],
    ["const store = require('./store.js'); void store;", 1],
    ["import type { Store } from './store.js'; export type Port = Store;", 0],
  ]),
  ...queueRule('apps/api/src/ports/time.ts', 'api-layers', [
    [
      "import type { CategoriesRepo } from '../time/categories-repo.js'; export type Port = CategoriesRepo;",
      1,
    ],
    [
      "import type { CategoriesRepo } from '../time/categories-port.js'; export type Port = CategoriesRepo;",
      0,
    ],
  ]),
  ...queueRule('apps/api/src/app-commands.ts', 'api-layers', [
    ["import { createStore } from './time/store.js'; void createStore;", 0],
  ]),
];

void test('API imports enforce HTTP and port directions across import syntaxes', () => {
  assertQueuedRules(apiLayerChecks);
});

const aliasBoundaryChecks = [
  ...queueRule('apps/api/src/work-analytics/routes.ts', 'api-layers', [
    ["import pg from 'pg'; void pg;", 1],
    ["export * from './store';", 1],
  ]),
  ...queueRule('apps/api/src/company/store.ts', 'no-manual-transaction', [
    ["import pg from 'pg'; const pool = new pg.Pool(); void pool.connect();", 1],
  ]),
];

void test('backend boundaries follow aliases across api-layers and manual transactions', () => {
  assertQueuedRules(aliasBoundaryChecks);
});

const reduceInvalidCheck = queueCodes(
  'apps/web/src/domain/rows.ts',
  `
    export const list = rows => rows.reduce((acc, row) => [...acc, row], []);
    export const index = rows => rows.reduce((acc, row) => ({...acc, [row.id]: row}), {});
  `,
);
const reduceValidCheck = queueCodes(
  'apps/web/src/domain/rows.ts',
  `
    export const total = rows => rows.reduce((sum, row) => sum + row.value, 0);

    export const index = rows => new Map(rows.map(row => [row.id, row]));
  `,
);

void test('reduce can sum or fill a local index without copying the accumulator', () => {
  const code = 'oxc(no-accumulating-spread)';

  assert.equal(reduceInvalidCheck().filter((rule) => rule === code).length, 2);
  assert.deepEqual(reduceValidCheck(), []);
});

const duplicateBranchSource =
  'export function decide(a,b) { if(a) { return 1; } else if(b) { return 1; } return 2; }';
const duplicateBranchInvalid = queueCodes('apps/api/src/domain/access.ts', duplicateBranchSource);
const duplicateBranchValid = queueCodes(
  'apps/api/src/domain/access.ts',
  duplicateBranchSource.replace('return 1', 'return 0'),
);

void test('duplicate conditional branches are caught without collapsing different decisions', () => {
  const rule = 'sonarjs(no-duplicated-branches)';

  assert.ok(duplicateBranchInvalid().includes(rule));
  assert.ok(!duplicateBranchValid().includes(rule));
});

const nodeTestImports = `
    import check, { strictEqual as equal } from 'node:assert/strict';
    import { test as scenario } from 'node:test';
  `;
const meaningfulTestChecks = [
  'apps/api/src/probe.test.ts',
  'apps/web/test/probe.browser.e2e.mjs',
].flatMap((file) =>
  queueRule(file, 'meaningful-test', [
    [
      nodeTestImports +
        `
      scenario('empty', async () => {});
      scenario('trivial', () => { const x = read(); check.ok(true); equal(x, x); check.equal(1, 1); });
    `,
      4,
    ],
    [
      nodeTestImports +
        `
      scenario('real', () => { check.ok(read()); equal(read(), 1); check.equal(read(), read()); });
      scenario('delegated', verifyFlow);
      function other(check, scenario) { check.ok(true); scenario('different', () => {}); }
    `,
      0,
    ],
  ]),
);

void test('Node test lint distinguishes empty tests and constant assertions from helpers', () => {
  assertQueuedRules(meaningfulTestChecks);
});

const sortInvalidCheck = queueCodes(
  'apps/web/src/domain/sorting.ts',
  'export const order = (rows: number[]) => [...rows].sort();',
  ['--type-aware'],
);
const sortComparatorCheck = queueCodes(
  'apps/web/src/domain/sorting.ts',
  'export const order = (rows: number[]) => [...rows].sort((a,b) => a-b);',
  ['--type-aware'],
);
const sortStringsCheck = queueCodes(
  'apps/web/src/domain/sorting.ts',
  'export const order = (rows: string[]) => [...rows].sort();',
  ['--type-aware'],
);

void test('the type-aware configuration requires numeric sort order and accepts strings', () => {
  const rule = 'typescript(require-array-sort-compare)';

  assert.ok(sortInvalidCheck().includes(rule));
  assert.ok(!sortComparatorCheck().includes(rule));
  assert.ok(!sortStringsCheck().includes(rule));
});

const siblingKeyExpr = "model.data.board?.id ?? 'pending'";
const siblingKeyChecks = [
  [`<><Tags key={${siblingKeyExpr}}/><Types key={${siblingKeyExpr}}/></>`, true],
  ['<nav><A key="a"/><B key={"a"}/></nav>', true],
  ['<><Tags key={tagsId}/><Types key={typesId}/></>', false],
  ['<><A key={next()}/><B key={next()}/></>', false],
  ['<><div><A key={id}/></div><div><B key={id}/></div></>', false],
].map(([jsx, expected]) => [
  jsx,
  expected,
  queueCodes('apps/web/src/components/filters.tsx', `export const Filters = () => ${jsx};`),
]);

void test('sibling keys preserve board identity without reusing it for two filters', () => {
  for (const [jsx, expected, read] of siblingKeyChecks) {
    assert.equal(read().includes('atlas(sibling-keys)'), expected, jsx);
  }
});

const ordinaryRepoCheck = queueCodes(
  'apps/api/src/time/repo.ts',
  `import type { Pool } from 'pg';

export async function walk(pool: Pool, ids: string[], start: string | null) {
  for (const id of ids) await pool.query('select $1', [id]);

  let current = start;

  while (current) {
    const result = await pool.query('select parent from tree where id = $1', [current]);

    current = result.rows[0]?.parent ?? null;
  }
}
`,
);
const ordinaryRecordsCheck = queueCodes(
  'apps/web/src/domain/records.ts',
  `export const match = (rows: { id: string }[], tags: { id: string }[]) =>
  rows.map((row) => tags.find((tag) => tag.id === row.id));

export const single = (rows: { id: string }[], id: string) =>
  new Map(rows.map((row) => [row.id, row])).get(id);

export function ordered(items: number[]) {
  const copy = [...items];

  return copy.sort((a, b) => a - b)[0];
}

export const choices = (mode: boolean) => [
  mode ? 1 : 0,
  mode ? 2 : 0,
  mode ? 3 : 0,
  mode ? 4 : 0,
];

export const reportFilter = { project: 'all', transition: 'all' };
`,
);
const ordinaryMotionCheck = queueCodes(
  'apps/web/src/components/motion-probe.tsx',
  `export const MotionProbe = () => (
  <div className="transition-all focus:transition-[width,opacity]" style={{ transition: 'height 100ms' }} />
);
`,
);

void test('ordinary collection operations, loop queries and UI transitions pass without AST heuristics', () => {
  assert.deepEqual(ordinaryRepoCheck(), []);
  assert.deepEqual(ordinaryRecordsCheck(), []);
  assert.deepEqual(ordinaryMotionCheck(), []);
});
