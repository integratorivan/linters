import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBinding, memberName } from './bindings.mjs';
import { importedValue, localCallback } from './reatom-imports.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const trackedReads = new Map([
  ['readElementVirtualList', ['apps/web/src/components/virtual/virtual-list']],
  ['useReducedMotion', ['packages/demos/src/kit/reduced-motion', 'packages/demos/src/kit/index']],
]);
const trackedModels = new Map([
  ['createClosingDialogModel', { module: 'apps/web/src/components/ui/dialog.model', read: 'open' }],
  [
    'createCopyFeedbackModel',
    { module: 'apps/web/src/components/ui/copy-feedback.model', read: 'copied' },
  ],
]);
const functions = new Set(['ArrowFunctionExpression', 'FunctionDeclaration', 'FunctionExpression']);

function projectModule(source, filename) {
  if (source.startsWith('@/')) return path.resolve(root, 'apps/web', source.slice(2));
  if (/^\.\.?(?:\/|$)/.test(source)) return path.resolve(path.dirname(filename), source);
}

function projectImport(imported, filename) {
  if (!imported) return;

  const target = projectModule(imported.source, filename);
  if (!target) return;

  return path
    .relative(root, target)
    .split(path.sep)
    .join('/')
    .replace(/\.[jt]s$/, '');
}

function enclosingFunction(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (functions.has(parent.type)) return parent;
  }
}

function hasComponentName(owner) {
  const { parent } = owner;
  if (parent.type === 'ExportDefaultDeclaration') return true;
  if (parent.type === 'VariableDeclarator') return /^[A-Z]/.test(parent.id.name ?? '');
  return /^[A-Z]/.test(owner.id?.name ?? '');
}

function resolveCallback(sourceCode, expression) {
  if (functions.has(expression?.type)) return expression;

  const callback = localCallback(sourceCode, expression);
  if (functions.has(callback?.type)) return callback;
}

function memoResult(callback) {
  if (callback?.expression) return callback.body;

  const statements = callback?.body.body;
  if (statements?.length === 1 && statements[0].type === 'ReturnStatement') {
    return statements[0].argument;
  }
}

function modelInitializer(sourceCode, expression) {
  if (expression.type !== 'Identifier') return expression;

  const binding = findBinding(sourceCode, expression);
  if (binding?.type !== 'Variable' || binding.parent.kind !== 'const') return;
  if (binding.node.id.type === 'Identifier') return binding.node.init;
}

function modelFactory(sourceCode, expression) {
  const initializer = modelInitializer(sourceCode, expression);
  if (initializer?.type !== 'CallExpression') return;

  const imported = importedValue(sourceCode, initializer.callee);
  if (imported?.source !== 'react' || imported.name !== 'useMemo') return imported;

  const [callback] = initializer.arguments;
  if (!callback) return;

  const result = memoResult(resolveCallback(sourceCode, callback));
  if (result?.type === 'CallExpression') return importedValue(sourceCode, result.callee);
  return importedValue(sourceCode, callback);
}

function trackedReadName(sourceCode, callee, imported, filename) {
  const expected = trackedReads.get(imported?.name);

  if (expected) {
    const module = projectImport(imported, filename);
    if (expected.includes(module) || expected.includes(`${module}/index`)) return imported.name;
  }

  const read = memberName(callee);
  if (read !== 'copied' && read !== 'open') return;

  const factory = modelFactory(sourceCode, callee.object);
  const model = trackedModels.get(factory?.name);
  if (model?.read === read && projectImport(factory, filename) === model.module) return read;
}

export const trackedRead = {
  meta: {
    messages: {
      missingSubscription:
        '{{name}} читает состояние Reatom во время рендера. Оберни компонент в reatomComponent из @reatom/react или помести чтение в функцию рендера reatomFactoryComponent.',
    },
  },
  create(context) {
    const { filename, sourceCode } = context;
    const reads = [];
    const renders = new Set();
    const wrapped = new Set();
    const factories = new Set();
    const directRenders = new Set();
    const returns = [];

    function recordJsx(node) {
      const owner = enclosingFunction(node);

      if (owner && hasComponentName(owner)) renders.add(owner);
    }

    function recordFactoryRender(expression) {
      const render = resolveCallback(sourceCode, expression);

      if (render) wrapped.add(render);
    }

    return {
      JSXElement: recordJsx,
      JSXFragment: recordJsx,
      JSXOpeningElement({ name }) {
        if (name.type !== 'JSXIdentifier' || !/^[A-Z]/.test(name.name)) return;

        const owner = resolveCallback(sourceCode, name);

        if (owner) directRenders.add(owner);
      },
      CallExpression(node) {
        const imported = importedValue(sourceCode, node.callee);
        const name = trackedReadName(sourceCode, node.callee, imported, filename);

        if (name) reads.push({ node, name });

        if (imported?.source !== '@reatom/react' || node.parent.type === 'ExpressionStatement')
          return;

        if (imported.name === 'reatomComponent' || imported.name === 'reatomFactoryComponent') {
          const callback = resolveCallback(sourceCode, node.arguments[0]);
          if (!callback) return;

          if (imported.name === 'reatomComponent') wrapped.add(callback);
          else factories.add(callback);
        }
      },
      ReturnStatement(node) {
        returns.push(node);
      },
      'Program:exit'() {
        if (!reads.length) return;

        for (const factory of factories) {
          if (factory.expression) recordFactoryRender(factory.body);
        }

        for (const node of returns) {
          if (factories.has(enclosingFunction(node))) recordFactoryRender(node.argument);
        }

        for (const { node, name } of reads) {
          const owner = enclosingFunction(node);
          const unwrapped = renders.has(owner) && !wrapped.has(owner);

          if (!unwrapped && !directRenders.has(owner)) continue;

          context.report({ node, messageId: 'missingSubscription', data: { name } });
        }
      },
    };
  },
};
