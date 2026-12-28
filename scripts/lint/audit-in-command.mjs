import { findBinding, memberName } from './bindings.mjs';
import { importTarget, projectPath } from './module-paths.mjs';

function commandImport(context, identifier, imported) {
  const binding = findBinding(context.sourceCode, identifier);
  if (binding?.node?.imported?.name !== imported) return false;

  const source = binding.parent?.source?.value;
  const target = source && importTarget(context.filename, source);
  return target && projectPath(target) === 'apps/api/src/commands.js';
}

function commandContext(context, identifier) {
  if (identifier?.type !== 'Identifier') return false;

  const binding = findBinding(context.sourceCode, identifier);
  const type = binding?.name?.typeAnnotation?.typeAnnotation;
  return (
    type?.type === 'TSTypeReference' && commandImport(context, type.typeName, 'CommandContext')
  );
}

function auditType(context, declaration) {
  const type = declaration?.typeAnnotation?.typeAnnotation;
  if (type?.type !== 'TSTypeReference') return false;
  return findBinding(context.sourceCode, type.typeName)?.node?.imported?.name === 'AuditLog';
}

function auditReference(context, receiver, seen = new Set()) {
  if (!receiver || seen.has(receiver)) return false;

  seen.add(receiver);

  if (memberName(receiver) === 'audit') return true;
  if (receiver?.type !== 'Identifier') return false;

  const binding = findBinding(context.sourceCode, receiver);
  const declaration = binding?.name;
  if (declaration?.parent?.key?.name === 'audit') return true;
  return auditReference(context, binding?.node?.init, seen) || auditType(context, declaration);
}

function commandCallback(context, node) {
  const call = node.parent;
  if (call?.type !== 'CallExpression') return false;
  if (memberName(call.callee) === 'run')
    return call.arguments[0] === node && commandContext(context, call.callee.object);
  if (call.callee.type !== 'Identifier') return false;

  return commandImport(context, call.callee, 'commandOperation') && call.arguments[0] === node;
}

function rootIdentifier(node) {
  if (node?.type === 'MemberExpression') return rootIdentifier(node.object);
  return node?.type === 'Identifier' ? node : undefined;
}

function commandParameter(context, identifier, seen = new Set()) {
  if (!identifier || seen.has(identifier)) return false;

  seen.add(identifier);

  const binding = findBinding(context.sourceCode, identifier);
  if (binding?.type === 'Variable')
    return commandParameter(context, rootIdentifier(binding.node.init), seen);
  if (binding?.type !== 'Parameter') return false;

  const owner = binding.node;
  const first = owner.params[0];
  const inFirst =
    identifier.name === first?.name ||
    first?.properties?.some((property) => property.value?.name === identifier.name);
  return inFirst && commandCallback(context, owner);
}

export const auditInCommand = {
  meta: {
    messages: {
      captured:
        'Пиши обязательный аудит через первый параметр run/commandOperation, связанный с транзакцией команды.',
      independent:
        'Регистратор мутации принимает CommandContext, а не независимый пишущий AuditLog.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (memberName(node.callee) !== 'record') return;

        const receiver = rootIdentifier(node.callee.object);
        if (!auditReference(context, node.callee.object)) return;

        if (!commandParameter(context, receiver)) context.report({ node, messageId: 'captured' });
      },
      TSTypeReference(node) {
        if (node.typeName.type !== 'Identifier') return;

        const binding = findBinding(context.sourceCode, node.typeName);
        if (binding?.node?.imported?.name !== 'AuditLog') return;

        const annotation = node.parent;
        const parameter = annotation?.parent;
        const owner = parameter?.parent;
        if (!owner?.params?.includes(parameter)) return;
        if (commandCallback(context, owner)) return;

        context.report({ node, messageId: 'independent' });
      },
    };
  },
};
