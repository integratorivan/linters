import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiLayers } from './api-layers.mjs';
import { auditInCommand } from './audit-in-command.mjs';
import { noAwaitAssertion, noManualTransaction } from './backend-transactions.mjs';
import { cursorEntrypoints } from './cursor-entrypoints.mjs';
import { declaredDependency } from './dependencies.mjs';
import { domainBoundary } from './domain-boundary.mjs';
import { httpSuccessContract } from './http-success-contract.mjs';
import { meaningfulTest } from './meaningful-test.mjs';
import { publicEntrypoints } from './public-entrypoints.mjs';
import { queryMutationAdapter } from './query-mutation-adapter.mjs';
import { readableConditions } from './readable-conditions.mjs';
import { trackedRead } from './reatom-tracked-read.mjs';
import { separateDeclarations } from './separate-declarations.mjs';
import { siblingKeys } from './sibling-keys.mjs';
import { typeDeclarations } from './type-declarations.mjs';
import { webLayers } from './web-layers.mjs';

const backend = fileURLToPath(new URL('../../apps/api', import.meta.url));

function isBackend(source, filename) {
  if (/^@atlasfactory\/api(?:\/|$)/.test(source)) return true;
  if (!source.startsWith('.') && !path.isAbsolute(source)) return false;

  const target = path.resolve(path.dirname(filename), source);
  return target === backend || target.startsWith(backend + path.sep);
}

function isTypeDeclaration(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return true;
  return node.specifiers?.length > 0 && node.specifiers.every(isTypeSpecifier);
}

function isTypeSpecifier(specifier) {
  return specifier.importKind === 'type' || specifier.exportKind === 'type';
}

const apiBoundary = {
  meta: {
    messages: {
      forbidden: 'Используй только import type / export type из @atlasfactory/api-contracts.',
    },
  },
  create(context) {
    function check(node, source, typeOnly = false) {
      if (typeof source !== 'string') return;

      const isForbiddenImport =
        isBackend(source, context.filename) ||
        (source === '@atlasfactory/api-contracts' && !typeOnly);
      if (!isForbiddenImport) return;

      context.report({ node, messageId: 'forbidden' });
    }

    return {
      'ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration'(node) {
        check(node, node.source?.value, isTypeDeclaration(node));
      },
      ImportExpression(node) {
        check(node, node.source.value);
      },
      TSImportType(node) {
        check(node, node.source?.value ?? node.argument?.literal?.value);
      },
      TSExternalModuleReference(node) {
        check(node, node.expression.value);
      },
      'CallExpression[callee.name="require"]'(node) {
        check(node, node.arguments[0]?.value);
      },
    };
  },
};

export default {
  meta: { name: 'atlas' },
  rules: {
    'api-boundary': apiBoundary,
    'api-layers': apiLayers,
    'cursor-entrypoints': cursorEntrypoints,
    'http-success-contract': httpSuccessContract,
    'audit-in-command': auditInCommand,
    'no-manual-transaction': noManualTransaction,
    'no-await-assertion': noAwaitAssertion,
    'meaningful-test': meaningfulTest,
    'no-query-mutation-adapter': queryMutationAdapter,
    'reatom-tracked-read': trackedRead,
    'readable-conditions': readableConditions,
    'separate-declarations': separateDeclarations,
    'sibling-keys': siblingKeys,
    'type-declarations': typeDeclarations,
    'declared-dependency': declaredDependency,
    'web-layers': webLayers,
    'domain-boundary': domainBoundary,
    'public-entrypoints': publicEntrypoints,
  },
};
