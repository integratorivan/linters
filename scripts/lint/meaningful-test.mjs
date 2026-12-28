import { findBinding, memberName } from './bindings.mjs';

const equality = new Set(['equal', 'strictEqual', 'deepEqual', 'deepStrictEqual']);

function nodeCall(sourceCode, callee) {
  const identifier = callee.type === 'MemberExpression' ? callee.object : callee;
  if (identifier.type !== 'Identifier') return;

  const binding = findBinding(sourceCode, identifier);
  if (binding?.type !== 'ImportBinding') return;

  const source = binding.parent.source.value;
  const specifier = binding.node;

  if (callee === identifier) {
    if (specifier.type === 'ImportDefaultSpecifier') return { source, name: 'default' };
    if (specifier.type === 'ImportSpecifier') return { source, name: specifier.imported.name };
    return;
  }

  if (specifier.type === 'ImportSpecifier') return;
  return { source, name: memberName(callee) };
}

function emptyTest(callback) {
  if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression')
    return false;
  return callback.body.type === 'BlockStatement' && callback.body.body.length === 0;
}

function alwaysPasses(name, [actual, expected]) {
  if (name === 'ok' || name === 'default')
    return actual?.type === 'Literal' && Boolean(actual.value);
  if (!equality.has(name)) return false;
  if (!actual || !expected) return false;
  if (actual.type === 'Identifier' && expected.type === 'Identifier')
    return actual.name === expected.name;
  if (actual.type !== 'Literal' || expected.type !== 'Literal') return false;
  return !actual.regex && !expected.regex && Object.is(actual.value, expected.value);
}

export const meaningfulTest = {
  meta: {
    messages: {
      empty: 'Пустой тест. Проверь результат сценария или убери регистрацию.',
      constant: 'Эта проверка всегда проходит. Сравни наблюдаемый результат с ожиданием.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const call = nodeCall(context.sourceCode, node.callee);
        if (!call) return;

        const { source, name } = call;

        if (source === 'node:test') {
          const registersTest = ['test', 'it', 'default'].includes(name);

          if (registersTest && emptyTest(node.arguments.at(-1)))
            context.report({ node, messageId: 'empty' });
          return;
        }

        if (source !== 'node:assert' && source !== 'node:assert/strict') return;

        if (alwaysPasses(name, node.arguments)) context.report({ node, messageId: 'constant' });
      },
    };
  },
};
