import { memberName } from './bindings.mjs';
import { projectPath } from './module-paths.mjs';
import { pgReceiver, sqlText } from './pg-references.mjs';

function databaseOwner(filename) {
  return /^apps\/api\/src\/(?:db\/|migrations\/runner\.ts$)/.test(projectPath(filename));
}

export const noManualTransaction = {
  meta: {
    messages: {
      boundary:
        'Владельцем pg-соединения и транзакции должен быть db-модуль; используй inTransaction или CommandContext.',
    },
  },
  create(context) {
    if (databaseOwner(context.filename)) return {};
    return {
      CallExpression(node) {
        const method = memberName(node.callee);
        if (!['connect', 'query'].includes(method)) return;
        if (!pgReceiver(context, node.callee.object)) return;

        const ordinaryQuery =
          method === 'query' &&
          !/^\s*(?:BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION|SET\s+TRANSACTION|SAVEPOINT|RELEASE\s+SAVEPOINT|END|ABORT)\b/i.test(
            sqlText(node.arguments[0]) ?? '',
          );

        if (ordinaryQuery) return;

        context.report({ node, messageId: 'boundary' });
      },
    };
  },
};

export const noAwaitAssertion = {
  meta: { messages: { nullable: 'Обработай отсутствие результата после await явной проверкой.' } },
  create(context) {
    return {
      TSNonNullExpression(node) {
        if (node.expression.type === 'AwaitExpression')
          context.report({ node, messageId: 'nullable' });
      },
    };
  },
};
