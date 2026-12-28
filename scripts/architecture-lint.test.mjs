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
import { lintSources } from './fixtures/oxlint.mjs';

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

function diagnostics(file, source, args = []) {
  return lintSources(fixture, file, [source], args)[0].map((item) => item.code);
}

function expectRules(file, rule, cases) {
  const results = lintSources(
    fixture,
    file,
    cases.map(([source]) => source),
  );
  for (const [i, findings] of results.entries()) {
    const [source, count] = cases[i];
    assert.equal(
      findings.filter((item) => item.code === `atlas(${rule})`).length,
      count,
      `${file}: ${source}`,
    );
  }
}

function expectRule(file, source, rule, count) {
  expectRules(file, rule, [[source, count]]);
}

void test('all UI locations reject transport references, imports and aliases', () => {
  for (const file of [
    'components/probe.tsx',
    'feedback/probe.tsx',
    'pages/probe/probe.tsx',
    'components/probe.ts',
  ]) {
    const target = `apps/web/src/${file}`;

    expectRules(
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
    );

    expectRules(
      target,
      'web-layers',
      [
        'export function read(fetch, window) { fetch(); window.fetch(); }',
        'const model = { fetch() {} }; model.fetch();',
        "import type { Request } from '@/src/api/client'; export type Input = Request;",
        'export function accept(socket: WebSocket) { return socket; }',
      ].map((source) => [source, 0]),
    );
  }

  expectRule(
    'apps/web/src/pages/probe/probe.model.ts',
    "import { request } from '@/src/api/client'; void request;",
    'web-layers',
    0,
  );
  expectRule('apps/web/src/api/probe.ts', "void fetch('/api');", 'web-layers', 0);
});

void test('both domains reject framework, infrastructure and ambient side effects', () => {
  for (const app of ['api', 'web']) {
    const file = `apps/${app}/src/domain/probe.ts`;

    expectRules(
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
    );

    expectRules(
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
    );
  }
});

void test('domain tests support TypeScript and native ESM Node test imports', () => {
  for (const app of ['api', 'web']) {
    for (const extension of ['ts', 'mts', 'js', 'mjs']) {
      const file = `apps/${app}/src/domain/probe.test.${extension}`;

      expectRules(file, 'domain-boundary', [
        ["import assert from 'node:assert/strict'; assert.ok(true);", 0],
        ["import { readFileSync } from 'node:fs'; void readFileSync;", 1],
      ]);
    }
  }
});

void test('public entry points cover static, dynamic, type-only and normalized imports', () => {
  const file = 'apps/web/src/pages/probe/probe.ts';

  expectRules(
    file,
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
  );

  expectRules(
    file,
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
  );

  expectRule(
    'apps/web/src/workspace-team/probe.ts',
    "import './directory-entry';",
    'public-entrypoints',
    0,
  );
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

void test('switch default does not hide a missing union variant', () => {
  const file = 'apps/web/src/lib/probe.ts';
  const missing =
    "export function label(state: 'idle' | 'loading') { switch (state) { case 'idle': return 'Ready'; default: return 'Busy'; } }";
  const complete = missing.replace('default:', "case 'loading': default:");
  const code = 'typescript(switch-exhaustiveness-check)';

  assert.ok(diagnostics(file, missing, ['--type-aware']).includes(code));
  assert.ok(!diagnostics(file, complete, ['--type-aware']).includes(code));
});

void test('mandatory complexity limits apply to API/web and standalone config without spreading globally', () => {
  const checks = [[], ['--disable-nested-config', '-c', 'scripts/quality/complexity.json']];

  const branches = (count) =>
    `export function read(value) { ${Array.from({ length: count }, (_, i) => `if (value === ${i}) return ${i};`).join(' ')} return -1; }`;

  const nested = (count) =>
    `export function deep(value) { ${'if (value) {'.repeat(count)} return 1; ${'}'.repeat(count)} return 0; }`;

  for (const app of ['api', 'web']) {
    const file = `apps/${app}/src/lib/probe.ts`;

    for (const args of checks) {
      const probes = [
        [nested(4), 'eslint(max-depth)', false],
        [nested(5), 'eslint(max-depth)', true],
        [branches(15), 'sonarjs(cognitive-complexity)', false],
        [branches(16), 'sonarjs(cognitive-complexity)', true],
        [branches(19), 'eslint(complexity)', false],
        [branches(20), 'eslint(complexity)', true],
      ];
      const results = lintSources(
        fixture,
        file,
        probes.map(([source]) => source),
        args,
      );
      for (const [i, findings] of results.entries()) {
        const [, rule, rejected] = probes[i];
        assert.equal(
          findings.some((item) => item.code === rule),
          rejected,
          `${app}: ${rule}`,
        );
      }

      const cases = Array.from({ length: 25 }, (_, i) => `case ${i}: return ${i};`).join(' ');
      const source = `export function label(value) { switch (value) { ${cases} default: return -1; } }`;

      assert.ok(!diagnostics(file, source, args).includes('eslint(complexity)'));
    }
  }

  const complex = `${nested(5)}\n\n${branches(20)}`;

  for (const file of [
    'scripts/probe.mjs',
    'scripts/probe.test.mjs',
    'apps/web/test/probe.test.ts',
    'packages/demos/src/probe.tsx',
    'apps/landing/src/probe.ts',
  ]) {
    const codes = diagnostics(file, complex);

    for (const rule of ['eslint(max-depth)', 'sonarjs(cognitive-complexity)', 'eslint(complexity)'])
      assert.ok(!codes.includes(rule), `${file}: ${rule}`);
  }
});

void test('PostgreSQL transactions belong to DB owners and aliases remain PostgreSQL', () => {
  const source =
    "import type { Pool as Database } from 'pg'; export async function run(pool: Database) { const client = await pool.connect(); await client.query('BEGIN'); await client.query(`COMMIT`); await client.query({ text: 'ROLLBACK' }); }";

  expectRule('apps/api/src/company/store.ts', source, 'no-manual-transaction', 4);
  expectRule(
    'apps/api/src/company/store.ts',
    "import type { Pool } from 'pg'; export async function save(pool: Pool) { await pool.query('SAVEPOINT write'); await pool.query('RELEASE SAVEPOINT write'); }",
    'no-manual-transaction',
    2,
  );
  expectRule('apps/api/src/db/transaction.ts', source, 'no-manual-transaction', 0);
  expectRule('apps/api/src/db/listener.ts', source, 'no-manual-transaction', 0);
  expectRule('apps/api/src/migrations/runner.ts', source, 'no-manual-transaction', 0);
  expectRule(
    'apps/api/src/company/store.ts',
    "import { inTransaction } from '../db/transaction.js'; export const run = (pool) => inTransaction(pool, (client) => client.query('select 1'));",
    'no-manual-transaction',
    0,
  );
  expectRule(
    'apps/api/src/company/store.ts',
    "import { inTransaction } from '../db/transaction.js'; export const run = (pool) => inTransaction(pool, (client) => client.query('ROLLBACK'));",
    'no-manual-transaction',
    1,
  );
  expectRule(
    'apps/api/src/mcp/routes.ts',
    'export function run(server, transport) { return server.connect(transport); }',
    'no-manual-transaction',
    0,
  );
});

void test('nullable await must be narrowed explicitly', () => {
  expectRule(
    'apps/api/src/board/read.ts',
    'export async function read(repo) { return (await repo.read())!; }',
    'no-await-assertion',
    1,
  );
  expectRule(
    'apps/api/src/board/read.ts',
    'export async function read(repo) { const value = await repo.read(); if (!value) return null; return value; }',
    'no-await-assertion',
    0,
  );
});

void test('API imports enforce HTTP and port directions across import syntaxes', () => {
  for (const source of [
    "import { Error } from './store.js'; void Error;",
    "export * from './store.js';",
    "void import('./store.js');",
    "const store = require('./store.js'); void store;",
  ]) {
    expectRule('apps/api/src/work-analytics/routes.ts', source, 'api-layers', 1);
  }

  expectRule(
    'apps/api/src/work-analytics/routes.ts',
    "import type { Store } from './store.js'; export type Port = Store;",
    'api-layers',
    0,
  );
  expectRule(
    'apps/api/src/ports/time.ts',
    "import type { CategoriesRepo } from '../time/categories-repo.js'; export type Port = CategoriesRepo;",
    'api-layers',
    1,
  );
  expectRule(
    'apps/api/src/ports/time.ts',
    "import type { CategoriesRepo } from '../time/categories-port.js'; export type Port = CategoriesRepo;",
    'api-layers',
    0,
  );
  expectRule(
    'apps/api/src/app-commands.ts',
    "import { createStore } from './time/store.js'; void createStore;",
    'api-layers',
    0,
  );
});

void test('audit writes use the command callback parameter and reject captured stores', () => {
  const file = 'apps/api/src/company/operations.ts';

  expectRule(
    file,
    "import { commandOperation } from '../commands.js'; export const save = commandOperation(async ({ audit }) => { await audit.record({}); });",
    'audit-in-command',
    0,
  );
  expectRule(
    file,
    "import type { CommandContext } from '../commands.js'; export const save = (context: CommandContext<unknown>) => context.run(async (stores) => { await stores.audit.record({}); });",
    'audit-in-command',
    0,
  );
  expectRule(
    file,
    "import type { AuditLog } from '../ports/audit.js'; export const save = (context, audit: AuditLog) => context.run(async (stores) => { await audit.record(stores); });",
    'audit-in-command',
    2,
  );
  expectRule(
    'apps/api/src/company/routes.ts',
    "import type { AuditLog } from '../ports/audit.js'; export function register(app, audit: AuditLog) { void app; }",
    'audit-in-command',
    1,
  );
  expectRule(
    file,
    'export const read = (audit, logger) => { logger.record({}); return audit.list(); };',
    'audit-in-command',
    0,
  );
});

void test('login/register require method-specific imported reply contracts', () => {
  const file = 'apps/api/src/auth-routes.ts';

  expectRule(
    file,
    "export function register(app) { app.post('/api/login', async (_request, reply) => reply.code(200).send({})); }",
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    "type LoginRoute = {}; export function register(app) { app.post<LoginRoute>('/api/login', async (_request, reply) => reply.code(200).send({})); }",
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    "import type { LoginRoute as Login } from './accounts/http-contracts.js'; export function register(app) { app.post<Login>('/api/login', async (_request, reply) => reply.code(200).send({})); }",
    'http-success-contract',
    0,
  );
  expectRule(
    file,
    "import type { LoginRoute } from './accounts/http-contracts.js'; export function register(app) { app.get<LoginRoute>('/api/login', async (_request, reply) => reply.code(200).send({})); }",
    'http-success-contract',
    1,
  );
});

void test('declared cursor lists call shared encoding, decoding and SQL pair boundaries', () => {
  const file = 'apps/api/src/audit/store.ts';

  expectRule(file, 'export const cursor = (row) => row.at.toISOString();', 'cursor-entrypoints', 3);
  expectRule(
    file,
    "import { encodePageCursor as encode, decodePageCursor as decode } from '../domain/page-cursor.js'; import { pageCursorPredicate as predicate } from '../db/page-cursor.js'; export const page = (row, value) => ({ cursor: encode(row), where: predicate(decode(value)) });",
    'cursor-entrypoints',
    0,
  );
  expectRule(
    file,
    "import { encodePageCursor, decodePageCursor } from '../domain/page-cursor.js'; import { pageCursorPredicate } from '../db/page-cursor.js'; void [encodePageCursor, decodePageCursor, pageCursorPredicate];",
    'cursor-entrypoints',
    3,
  );
});

void test('backend boundaries follow aliases and reject counterfeit command helpers', () => {
  expectRule(
    'apps/api/src/work-analytics/routes.ts',
    "import pg from 'pg'; void pg;",
    'api-layers',
    1,
  );
  expectRule('apps/api/src/work-analytics/routes.ts', "export * from './store';", 'api-layers', 1);
  expectRule(
    'apps/api/src/company/store.ts',
    "import pg from 'pg'; const pool = new pg.Pool(); void pool.connect();",
    'no-manual-transaction',
    1,
  );
  expectRule(
    'apps/api/src/company/operations.ts',
    "import { commandOperation } from '../commands.js'; export const save = commandOperation(async ({ audit: journal }) => { await journal.record({}); });",
    'audit-in-command',
    0,
  );
  expectRule(
    'apps/api/src/company/operations.ts',
    "import { commandOperation } from '../fake.js'; export const save = commandOperation(async ({ audit: journal }) => { await journal.record({}); });",
    'audit-in-command',
    1,
  );
  expectRule(
    'apps/api/src/company/operations.ts',
    'export const save = (context) => context.run(async ({ audit: journal }) => { await journal.record({}); });',
    'audit-in-command',
    1,
  );
  expectRule(
    'apps/api/src/company/operations.ts',
    "import type { AuditLog as Journal } from '../ports/audit.js'; export const save = (journal: Journal) => journal.record({});",
    'audit-in-command',
    2,
  );
  expectRule(
    'apps/api/src/auth-routes.ts',
    "export const register = (app) => app.route({ method: 'POST', url: '/api/login', handler: async () => null });",
    'http-success-contract',
    1,
  );
});

void test('audit aliases retain command ownership without classifying unrelated logging', () => {
  const file = 'apps/api/src/company/operations.ts';

  expectRule(
    file,
    "import { commandOperation } from '../commands.js'; export const save = commandOperation(async (stores) => { const writer = stores.audit; await writer.record({}); });",
    'audit-in-command',
    0,
  );
  expectRule(
    file,
    "import { commandOperation } from '../commands.js'; export const save = (external) => commandOperation(async (stores) => { const writer = external.audit; await writer.record(stores); });",
    'audit-in-command',
    1,
  );
  expectRule(
    file,
    "import { commandOperation } from '../commands.js'; export const save = commandOperation(async (stores) => { const { audit: writer } = stores; await writer.record({}); });",
    'audit-in-command',
    0,
  );
  expectRule(
    file,
    'export const log = (audit) => audit.record("plain logging");',
    'audit-in-command',
    0,
  );
});

void test('HTTP handlers bind each explicit and implicit response to a status', () => {
  const file = 'apps/api/src/auth-routes.ts';

  const registration = (body) =>
    "import type { LoginRoute } from './accounts/http-contracts.js'; export const register = (app) => app.post<LoginRoute>('/api/login', async (_request, reply) => " +
    body +
    ');';

  for (const body of [
    '({ error: "wrong success" })',
    'reply.send({ error: "wrong success" })',
    '{ return { error: "wrong success" }; }',
    '{ return reply.send({ error: "wrong success" }); }',
    '{ return; }',
    '{ reply.send({ error: "wrong success" }); }',
  ])
    expectRule(file, registration(body), 'http-success-contract', 1);

  for (const body of [
    'reply.code(200).send({})',
    '{ return reply.code(200).send({}); }',
    '{ if (true) return reply.code(500).send({ error: "failed" }); return reply.code(200).send({}); }',
  ])
    expectRule(file, registration(body), 'http-success-contract', 0);
});

void test('HTTP status checks resolve named handlers before and after registration', () => {
  const file = 'apps/api/src/auth-routes.ts';
  const prelude =
    "import type { LoginRoute } from './accounts/http-contracts.js'; import type { FastifyReply, FastifyRequest } from 'fastify';";
  const registration = "app.post<LoginRoute>('/api/login', handler);";
  const declarations = [
    'async function handler(request: FastifyRequest<LoginRoute>, reply: FastifyReply<LoginRoute>) { BODY }',
    'const handler = async (request: FastifyRequest<LoginRoute>, reply: FastifyReply<LoginRoute>) => { BODY };',
    'const handler = async (request: FastifyRequest<LoginRoute>, reply: FastifyReply<LoginRoute>) => EXPRESSION;',
  ];

  const cases = [];
  for (const declaration of declarations) {
    for (const [expression, count] of [
      ['({ error: "wrong success" })', 1],
      ['reply.send({})', 1],
      ['reply.code(200).send({})', 0],
      ['sender.send({})', 1],
    ]) {
      const source = declaration
        .replace('BODY', `return ${expression};`)
        .replace('EXPRESSION', expression);

      cases.push([prelude + source + registration, count]);
      cases.push([prelude + registration + source, count]);
    }
  }

  expectRules(file, 'http-success-contract', cases);
  expectRule(
    file,
    prelude + 'import { handler } from "./external.js";' + registration,
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    prelude + 'const handler = createHandler();' + registration,
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    prelude +
      'const work = async (request: FastifyRequest<LoginRoute>, reply: FastifyReply<LoginRoute>) => reply.send({}); const handler = work;' +
      registration,
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    prelude +
      'async function handler(request: FastifyRequest<LoginRoute>, reply: FastifyReply<LoginRoute>) { sender.send({}); sender.code(200).send({}); return reply.code(200).send({}); }' +
      registration,
    'http-success-contract',
    0,
  );
  expectRule(
    file,
    prelude +
      'async function handler(request: FastifyRequest<LoginRoute>, reply: FastifyReply<LoginRoute>) { reply.send({}); return reply.code(200).send({}); }' +
      registration,
    'http-success-contract',
    1,
  );
});

void test('HTTP handlers with unavailable bodies report a diagnostic without inspecting another function', () => {
  const file = 'apps/api/src/auth-routes.ts';
  const prelude = "import type { LoginRoute } from './accounts/http-contracts.js';";

  expectRule(
    file,
    prelude +
      "export function register(app, handler) { app.post<LoginRoute>('/api/login', handler); }",
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    prelude +
      "declare function handler(request, reply): unknown; app.post<LoginRoute>('/api/login', handler);",
    'http-success-contract',
    1,
  );
});

void test('HTTP reply annotations preserve the registered contract instead of widening send', () => {
  const file = 'apps/api/src/auth-routes.ts';
  const prelude =
    "import type { FastifyInstance, FastifyReply as Reply, FastifyRequest } from 'fastify'; import type { LoginRoute as Login, RegisterRoute } from './accounts/http-contracts.js'; declare const app: FastifyInstance; declare const session: Login['Reply'][200];";

  for (const [annotation, count] of [
    ['Reply', 1],
    ['Reply<Login>', 0],
    ['Reply<RegisterRoute>', 1],
  ]) {
    const handler = `async (_request: FastifyRequest<Login>, reply: ${annotation}) => reply.code(200).send(session)`;

    expectRule(
      file,
      prelude + `app.post<Login>('/api/login', ${handler});`,
      'http-success-contract',
      count,
    );
    expectRule(
      file,
      prelude + `const handler = ${handler}; app.post<Login>('/api/login', handler);`,
      'http-success-contract',
      count,
    );
  }

  expectRule(
    file,
    prelude +
      "app.post<Login>('/api/login', async (_request, reply: Reply) => reply.code(200).send(null));",
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    prelude +
      "app.post<RegisterRoute>('/api/login', async (_request, reply: Reply<RegisterRoute>) => reply.code(201).send(session));",
    'http-success-contract',
    1,
  );
  expectRule(
    file,
    prelude +
      "app.post<RegisterRoute>('/api/register', async (_request, reply: Reply<RegisterRoute>) => reply.code(201).send(session));",
    'http-success-contract',
    0,
  );
  expectRule(
    file,
    prelude +
      "import type { FastifyReply } from './fake.js'; app.post<Login>('/api/login', async (_request, reply: FastifyReply<Login>) => reply.code(200).send(session));",
    'http-success-contract',
    1,
  );
});

void test('reduce can sum or fill a local index without copying the accumulator', () => {
  const file = 'apps/web/src/domain/rows.ts';
  const code = 'oxc(no-accumulating-spread)';
  const invalid = diagnostics(
    file,
    `
    export const list = rows => rows.reduce((acc, row) => [...acc, row], []);
    export const index = rows => rows.reduce((acc, row) => ({...acc, [row.id]: row}), {});
  `,
  );

  assert.equal(invalid.filter((rule) => rule === code).length, 2);
  assert.deepEqual(
    diagnostics(
      file,
      `
    export const total = rows => rows.reduce((sum, row) => sum + row.value, 0);

    export const index = rows => new Map(rows.map(row => [row.id, row]));
  `,
    ),
    [],
  );
});

void test('duplicate conditional branches are caught without collapsing different decisions', () => {
  const file = 'apps/api/src/domain/access.ts';
  const source =
    'export function decide(a,b) { if(a) { return 1; } else if(b) { return 1; } return 2; }';
  const rule = 'sonarjs(no-duplicated-branches)';

  assert.ok(diagnostics(file, source).includes(rule));
  assert.ok(!diagnostics(file, source.replace('return 1', 'return 0')).includes(rule));
});

void test('Node test lint distinguishes empty tests and constant assertions from helpers', () => {
  const imports = `
    import check, { strictEqual as equal } from 'node:assert/strict';
    import { test as scenario } from 'node:test';
  `;

  for (const file of ['apps/api/src/probe.test.ts', 'apps/web/test/probe.browser.e2e.mjs']) {
    expectRule(
      file,
      imports +
        `
      scenario('empty', async () => {});
      scenario('trivial', () => { const x = read(); check.ok(true); equal(x, x); check.equal(1, 1); });
    `,
      'meaningful-test',
      4,
    );
    expectRule(
      file,
      imports +
        `
      scenario('real', () => { check.ok(read()); equal(read(), 1); check.equal(read(), read()); });
      scenario('delegated', verifyFlow);
      function other(check, scenario) { check.ok(true); scenario('different', () => {}); }
    `,
      'meaningful-test',
      0,
    );
  }
});

void test('the type-aware configuration requires numeric sort order and accepts strings', () => {
  const file = 'apps/web/src/domain/sorting.ts';

  const inspect = (source) => diagnostics(file, source, ['--type-aware']);

  const rule = 'typescript(require-array-sort-compare)';

  assert.ok(inspect('export const order = (rows: number[]) => [...rows].sort();').includes(rule));
  assert.ok(
    !inspect('export const order = (rows: number[]) => [...rows].sort((a,b) => a-b);').includes(
      rule,
    ),
  );
  assert.ok(!inspect('export const order = (rows: string[]) => [...rows].sort();').includes(rule));
});

void test('sibling keys preserve board identity without reusing it for two filters', () => {
  const file = 'apps/web/src/components/filters.tsx';
  const key = "model.data.board?.id ?? 'pending'";
  const cases = [
    [`<><Tags key={${key}}/><Types key={${key}}/></>`, true],
    ['<nav><A key="a"/><B key={"a"}/></nav>', true],
    ['<><Tags key={tagsId}/><Types key={typesId}/></>', false],
    ['<><A key={next()}/><B key={next()}/></>', false],
    ['<><div><A key={id}/></div><div><B key={id}/></div></>', false],
  ];

  for (const [jsx, expected] of cases) {
    const codes = diagnostics(file, `export const Filters = () => ${jsx};`);

    assert.equal(codes.includes('atlas(sibling-keys)'), expected, jsx);
  }
});

void test('ordinary collection operations, loop queries and UI transitions pass without AST heuristics', () => {
  assert.deepEqual(
    diagnostics(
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
    ),
    [],
  );

  assert.deepEqual(
    diagnostics(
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
    ),
    [],
  );

  assert.deepEqual(
    diagnostics(
      'apps/web/src/components/motion-probe.tsx',
      `export const MotionProbe = () => (
  <div className="transition-all focus:transition-[width,opacity]" style={{ transition: 'height 100ms' }} />
);
`,
    ),
    [],
  );
});
