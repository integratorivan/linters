import { findBinding, memberName } from './bindings.mjs';

function importedPgType(context, name) {
  if (name?.type === 'MemberExpression') {
    const binding = findBinding(context.sourceCode, name.object);
    return binding?.parent?.source?.value === 'pg' && ['Pool', 'Client'].includes(memberName(name));
  }

  if (name?.type !== 'Identifier') return false;

  const binding = findBinding(context.sourceCode, name);
  const source = binding?.parent?.source?.value;
  const imported = binding?.node?.imported?.name;

  if (source === 'pg') return ['Pool', 'PoolClient', 'Client'].includes(imported);
  return imported === 'Db' && /(?:^|\/)db\/transaction\.js$/.test(source ?? '');
}

function transactionClient(source, binding) {
  if (binding?.type !== 'Parameter') return false;

  const callback = binding.node;
  const call = callback.parent;
  if (callback.params[0] !== binding.name || call.type !== 'CallExpression') return false;
  if (call.arguments[1] !== callback || call.callee.type !== 'Identifier') return false;

  const owner = findBinding(source, call.callee);
  const name = owner?.node.imported?.name;
  if (name !== 'inTransaction' && name !== 'inReadSnapshot') return false;

  return /(?:^|\/)db\/transaction\.js$/.test(owner.parent.source.value);
}

export function pgReceiver(context, node, seen = new Set()) {
  if (!node || seen.has(node)) return false;

  seen.add(node);

  if (node.type === 'AwaitExpression') return pgReceiver(context, node.argument, seen);
  if (node.type === 'NewExpression') return importedPgType(context, node.callee);
  if (node.type === 'CallExpression' && memberName(node.callee) === 'connect')
    return pgReceiver(context, node.callee.object, seen);
  if (node.type !== 'Identifier') return false;

  const binding = findBinding(context.sourceCode, node);
  if (transactionClient(context.sourceCode, binding)) return true;

  const annotation = binding?.name?.typeAnnotation?.typeAnnotation;

  if (annotation?.type === 'TSTypeReference' && importedPgType(context, annotation.typeName))
    return true;
  return pgReceiver(context, binding?.node?.init, seen);
}

export function sqlText(node) {
  if (typeof node?.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral') return node.quasis[0]?.value.cooked;
  if (node?.type === 'ObjectExpression')
    return sqlText(node.properties.find((item) => item.key?.name === 'text')?.value);
}
