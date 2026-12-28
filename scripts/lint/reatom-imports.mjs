import { findBinding, memberName } from './bindings.mjs';

function valueImport(sourceCode, identifier) {
  const binding = findBinding(sourceCode, identifier);
  if (binding?.type !== 'ImportBinding') return;
  if (binding.parent.importKind === 'type' || binding.node.importKind === 'type') return;
  return binding;
}

export function localCallback(sourceCode, expression) {
  if (expression?.type !== 'Identifier' && expression?.type !== 'JSXIdentifier') return;

  const binding = findBinding(sourceCode, expression);
  if (binding?.type === 'FunctionName') return binding.node;
  if (binding?.type === 'Variable' && binding.parent.kind === 'const') return binding.node.init;
}

export function importedValue(sourceCode, expression) {
  if (expression.type === 'Identifier') {
    const binding = valueImport(sourceCode, expression);
    if (binding?.node.type !== 'ImportSpecifier') return;

    const { imported } = binding.node;
    return { source: binding.parent.source.value, name: imported.name ?? imported.value };
  }

  if (expression.type !== 'MemberExpression' || expression.object.type !== 'Identifier') return;

  const binding = valueImport(sourceCode, expression.object);
  if (binding?.node.type !== 'ImportNamespaceSpecifier') return;
  return { source: binding.parent.source.value, name: memberName(expression) };
}

export function coreExport(sourceCode, expression) {
  const imported = importedValue(sourceCode, expression);
  if (imported?.source === '@reatom/core') return imported.name;
}
