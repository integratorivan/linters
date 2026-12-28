import { findBinding, memberName } from './bindings.mjs';
import { coreExport } from './reatom-imports.mjs';

function isAsyncDataAction(sourceCode, expression) {
  const visited = new Set();
  let hasAsyncData = false;

  while (expression && !visited.has(expression)) {
    visited.add(expression);

    if (expression.type === 'Identifier') {
      const binding = findBinding(sourceCode, expression);
      if (binding?.type !== 'Variable' || binding.parent.kind !== 'const') return false;

      expression = binding.node.init;
      continue;
    }

    if (expression.type !== 'CallExpression') return false;

    const { callee } = expression;
    if (coreExport(sourceCode, callee) === 'action') return hasAsyncData;
    if (memberName(callee) !== 'extend') return false;

    hasAsyncData ||= expression.arguments.some(
      (arg) =>
        arg.type === 'CallExpression' && coreExport(sourceCode, arg.callee) === 'withAsyncData',
    );
    expression = callee.object;
  }

  return false;
}

export const asyncDataReset = {
  meta: {
    messages: {
      reset:
        'У action с withAsyncData сбрасывай результат через .data.reset(). Для отмены запроса вызови .abort().',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (memberName(node) !== 'reset') return;

        if (isAsyncDataAction(context.sourceCode, node.object))
          context.report({ node, messageId: 'reset' });
      },
    };
  },
};
