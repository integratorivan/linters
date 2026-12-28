import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');

void test('TypeScript rejects nullable success, wrong status and wrong successful payload', () => {
  const fixture = mkdtempSync(path.join(tmpdir(), 'atlas-http-contract-'));

  symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), 'junction');

  const contracts = path.join(root, 'apps/api/src/accounts/http-contracts.js');
  const cases = new Map();

  try {
    for (const [route, status] of [
      ['LoginRoute', 200],
      ['RegisterRoute', 201],
    ]) {
      for (const [body, valid, replyType] of [
        [`return reply.code(${status}).send(session);`, true],
        ['return reply.code(500).send({ error: "missing actor" });', true],
        [`return reply.code(${status}).send(null);`, false],
        [`return reply.code(${status}).send({ error: "wrong success" });`, false],
        ['return reply.code(202).send(session);', false],
        ['return null;', false],
        [`return reply.code(${status}).send(null);`, true, 'FastifyReply'],
        [`return reply.code(${status}).send(null);`, false, `FastifyReply<${route}>`],
        [`return reply.code(${status}).send(session);`, true, `FastifyReply<${route}>`],
      ]) {
        const imports = `import '@fastify/cookie'; import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'; import type { ${route} } from ${JSON.stringify(contracts)}; declare const app: FastifyInstance; declare const session: ${route}['Reply'][${status}];`;
        const registration = replyType
          ? `const handler = async (_request: FastifyRequest<${route}>, reply: ${replyType}) => { ${body} }; app.post<${route}>('/probe', handler);`
          : `app.post<${route}>('/probe', async (_request, reply) => { ${body} });`;

        const file = path.join(fixture, `probe-${cases.size}.ts`);
        writeFileSync(file, imports + registration);
        cases.set(file, valid);
      }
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
