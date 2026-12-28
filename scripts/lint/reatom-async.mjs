import { memberName } from './bindings.mjs';
import { coreExport, localCallback } from './reatom-imports.mjs';

const callbackPositions = new Map([
  ['action', 0],
  ['addCallHook', 1],
  ['addChangeHook', 1],
  ['addErrorHook', 1],
  ['computed', 0],
  ['effect', 0],
  ['withCallHook', 0],
  ['withChangeHook', 0],
  ['withConnectHook', 0],
  ['withErrorHook', 0],
]);

const typeAssertions = new Set([
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

function enclosingFunction(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type.endsWith('FunctionExpression') || parent.type === 'FunctionDeclaration') {
      return parent;
    }
  }
}

function isLegacySchedule(expression) {
  const { callee } = expression;
  if (callee?.type !== 'MemberExpression') return false;
  return callee.object.name === 'ctx' && memberName(callee) === 'schedule';
}

function isWrapCall(sourceCode, expression) {
  if (typeAssertions.has(expression.type)) return isWrapCall(sourceCode, expression.expression);
  if (expression.type !== 'CallExpression') return false;
  return coreExport(sourceCode, expression.callee) === 'wrap';
}

export const asyncRule = {
  meta: {
    messages: {
      missingWrap:
        'Оберни ожидаемое значение в wrap из @reatom/core, чтобы восстановить контекст Reatom после await.',
      legacySchedule: 'Замени устаревший ctx.schedule на wrap из @reatom/core.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const callbacks = new Set();
    const unchecked = [];
    return {
      CallExpression(node) {
        const position = callbackPositions.get(coreExport(sourceCode, node.callee));
        if (position === undefined) return;

        const argument = node.arguments[position];
        const callback = localCallback(sourceCode, argument) ?? argument;

        if (callback?.async) callbacks.add(callback);
      },
      AwaitExpression(node) {
        if (!isWrapCall(sourceCode, node.argument)) unchecked.push(node);
      },
      'Program:exit'() {
        for (const node of unchecked) {
          if (!callbacks.has(enclosingFunction(node))) continue;

          context.report({
            node,
            messageId: isLegacySchedule(node.argument) ? 'legacySchedule' : 'missingWrap',
          });
        }
      },
    };
  },
};
