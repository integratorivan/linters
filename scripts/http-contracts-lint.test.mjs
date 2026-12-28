import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');

void test('TypeScript enforces typed HTTP route contracts and transactional audit via CommandContext', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'atlas-http-contract-'));

  symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'junction');

  const contracts = path.join(root, 'apps/api/src/accounts/http-contracts.js');
  const typedRoute = path.join(root, 'apps/api/src/typed-route.js');
  const commands = path.join(root, 'apps/api/src/commands.js');
  const auditPort = path.join(root, 'apps/api/src/ports/audit.js');
  const cases = new Map();

  try {
    for (const [route, status] of [
      ['LoginRoute', 200],
      ['RegisterRoute', 201],
    ]) {
      for (const [body, valid] of [
        [`return { status: ${status}, body: session };`, true],
        ['return { status: 500, body: { error: "missing actor" } };', true],
        [`return { status: ${status}, body: null };`, false],
        [`return { status: ${status}, body: { error: "wrong success" } };`, false],
        ['return { status: 202, body: session };', false],
        ['return null;', false],
        ['return { error: "bare object" };', false],
        ['reply.send(session); return { status: 500, body: { error: "x" } };', false],
      ]) {
        const imports = `import '@fastify/cookie'; import type { FastifyInstance } from 'fastify'; import type { ${route} } from ${JSON.stringify(contracts)}; import { registerTypedRoute } from ${JSON.stringify(typedRoute)}; declare const app: FastifyInstance; declare const session: ${route}['Reply'][${status}];`;
        const registration = `registerTypedRoute<${route}>(app, 'POST', '/probe', async (_request, reply) => { ${body} });`;

        const file = path.join(fixture, `probe-${cases.size}.ts`);
        writeFileSync(file, imports + registration);
        cases.set(file, valid);
      }
    }

    const auditPrelude = `import { commandOperation, type CommandContext } from ${JSON.stringify(commands)}; import type { AuditLog } from ${JSON.stringify(auditPort)}; declare const context: CommandContext<{ audit: AuditLog }>; declare const event: Parameters<AuditLog['record']>[0];`;
    for (const [source, valid] of [
      ['void context.stores.audit.list({ limit: 10, workspaceId: "ws" });', true],
      ['void context.run(async ({ audit }) => audit.record(event));', true],
      [
        'const save = commandOperation(async ({ audit }: { audit: AuditLog }) => audit.record(event)); void save(context);',
        true,
      ],
      ['void context.stores.audit.record(event);', false],
      ['const writable: AuditLog = context.stores.audit; void writable;', false],
      ['void context.snapshot(async ({ audit }) => audit.record(event));', false],
    ]) {
      const file = path.join(fixture, `audit-${cases.size}.ts`);
      writeFileSync(file, auditPrelude + source);
      cases.set(file, valid);
    }

    const options = {
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    };
    const host = ts.createCompilerHost(options);
    const program = ts.createProgram([...cases.keys()], options, host);
    const errors = ts.getPreEmitDiagnostics(program);
    const rejected = new Set(errors.map((error) => error.file?.fileName));
    const expected = [...cases].filter(([, valid]) => !valid).map(([file]) => file);
    assert.deepEqual(rejected, new Set(expected), ts.formatDiagnostics(errors, host));
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
