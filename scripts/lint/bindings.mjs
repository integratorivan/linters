export function findBinding(sourceCode, identifier) {
  for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const binding = scope.set.get(identifier.name);
    if (binding) return binding.defs[0];
  }
}

export function memberName(node) {
  if (node.type !== 'MemberExpression') return;
  if (node.computed) return node.property.value;
  return node.property.name;
}
