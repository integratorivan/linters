import { findBinding, memberName } from './bindings.mjs';
import { importTarget, projectPath } from './module-paths.mjs';

const routes = new Map([
  ['/api/login', 'LoginRoute'],
  ['/api/register', 'RegisterRoute'],
]);

function linkedContract(context, node, expected) {
  const reference = (node.typeArguments ?? node.typeParameters)?.params?.[0];
  if (reference?.type !== 'TSTypeReference') return false;

  const binding = findBinding(context.sourceCode, reference.typeName);
  if (binding?.node?.imported?.name !== expected) return false;

  const source = binding.parent?.source?.value;
  const target = source && importTarget(context.filename, source);
  return target && projectPath(target) === 'apps/api/src/accounts/http-contracts.js';
}

function typedReply(context, handler, registration, expected) {
  const annotation = handler.params[1]?.typeAnnotation?.typeAnnotation;
  if (!annotation) return registration.arguments.at(-1) === handler;
  if (annotation.type !== 'TSTypeReference') return false;

  const binding = findBinding(context.sourceCode, annotation.typeName);
  const officialReply =
    binding?.parent?.source?.value === 'fastify' &&
    binding?.node?.imported?.name === 'FastifyReply';
  return officialReply && linkedContract(context, annotation, expected);
}

function localHandler(context, node, seen = new Set()) {
  if (!node || seen.has(node)) return;

  seen.add(node);

  const functionBody =
    ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(node.type) &&
    node.body;
  if (functionBody) return node;
  if (node.type !== 'Identifier') return;

  const binding = findBinding(context.sourceCode, node);
  if (binding?.type === 'Variable') return localHandler(context, binding.node.init, seen);
  if (binding?.type === 'FunctionName') return localHandler(context, binding.node, seen);
}

function replyReceiver(context, node, handler) {
  if (node?.type === 'CallExpression') return replyReceiver(context, node.callee.object, handler);
  if (node?.type !== 'Identifier') return false;
  return findBinding(context.sourceCode, node)?.name === handler.params[1];
}

function explicitStatusReply(context, expression, handler) {
  if (expression?.type !== 'CallExpression' || memberName(expression.callee) !== 'send')
    return false;

  const status = expression.callee.object;
  if (status?.type !== 'CallExpression' || !['code', 'status'].includes(memberName(status.callee)))
    return false;

  const receiver = status.callee.object;
  if (receiver?.type !== 'Identifier') return false;
  return findBinding(context.sourceCode, receiver)?.name === handler.params[1];
}

function returnOwner(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (/Function/.test(parent.type)) return parent;
  }
}

export const httpSuccessContract = {
  meta: {
    messages: {
      annotation:
        'Явный тип reply должен быть FastifyReply<LoginRoute/RegisterRoute> из официальных импортов; у именованного обработчика аннотация обязательна.',
      handler: 'Обработчик login/register должен быть локальной функцией с проверяемым телом.',
      status:
        'Возвращай reply.code(статус).send(тело), чтобы TypeScript проверял тело конкретного HTTP-статуса.',
      reply:
        'Login/register регистрируются методом post с импортированным LoginRoute/RegisterRoute; успешный статус и Session проверяет TypeScript.',
    },
  },
  create(context) {
    const handlers = new Set();
    const returns = [];
    const sends = [];
    const reported = new Set();

    function checkResponse(expression, handler, fallback = expression) {
      if (explicitStatusReply(context, expression, handler)) return;

      const node = expression ?? fallback;
      if (reported.has(node)) return;

      reported.add(node);
      context.report({ node, messageId: 'status' });
    }

    return {
      CallExpression(node) {
        const method = memberName(node.callee);

        if (method === 'send') sends.push(node);

        if (!['post', 'get', 'put', 'patch', 'delete', 'route'].includes(method)) return;

        const argument = node.arguments[0];
        const routePath =
          argument?.value ??
          argument?.properties?.find((property) => property.key?.name === 'url')?.value?.value;
        const expected = routes.get(routePath);
        if (!expected) return;

        const valid = method === 'post' && linkedContract(context, node, expected);

        if (!valid) {
          context.report({ node, messageId: 'reply' });
          return;
        }

        const handler = localHandler(context, node.arguments.at(-1));

        if (!handler) {
          context.report({ node, messageId: 'handler' });
          return;
        }

        if (!typedReply(context, handler, node, expected))
          context.report({ node: handler, messageId: 'annotation' });

        handlers.add(handler);
      },
      ReturnStatement(node) {
        returns.push(node);
      },
      'Program:exit'() {
        for (const handler of handlers) {
          if (handler.body.type !== 'BlockStatement') checkResponse(handler.body, handler);
        }

        for (const node of returns) {
          const handler = returnOwner(node);

          if (handlers.has(handler)) checkResponse(node.argument, handler, node);
        }

        for (const node of sends) {
          const handler = returnOwner(node);

          if (!handlers.has(handler)) continue;

          if (replyReceiver(context, node.callee.object, handler)) checkResponse(node, handler);
        }
      },
    };
  },
};
