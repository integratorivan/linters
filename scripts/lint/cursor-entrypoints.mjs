import { findBinding } from './bindings.mjs';
import { importTarget, projectPath } from './module-paths.mjs';

const required = new Map([
  ['encodePageCursor', 'apps/api/src/domain/page-cursor.js'],
  ['decodePageCursor', 'apps/api/src/domain/page-cursor.js'],
  ['pageCursorPredicate', 'apps/api/src/db/page-cursor.js'],
]);

export const cursorEntrypoints = {
  meta: {
    messages: {
      missing:
        'Курсорный список обязан вызывать {{name}} из {{source}}: точное время и ID образуют одну границу страницы.',
    },
  },
  create(context) {
    const called = new Set();
    return {
      CallExpression(node) {
        if (node.callee.type !== 'Identifier') return;

        const binding = findBinding(context.sourceCode, node.callee);
        const name = binding?.node?.imported?.name;
        const source = binding?.parent?.source?.value;
        if (!required.has(name) || !source) return;

        const target = importTarget(context.filename, source);

        if (target && projectPath(target) === required.get(name)) called.add(name);
      },
      'Program:exit'(node) {
        for (const [name, source] of required) {
          if (!called.has(name))
            context.report({ node, messageId: 'missing', data: { name, source } });
        }
      },
    };
  },
};
