import { findBinding, memberName } from './bindings.mjs';

const owners = new Set(['globalThis', 'global', 'window', 'self']);

export function globalReferences(context, names, report) {
  function isGlobal(node) {
    return node?.type === 'Identifier' && !findBinding(context.sourceCode, node);
  }

  return {
    Identifier(node) {
      if (!names.has(node.name) || !isGlobal(node)) return;

      const references = context.sourceCode.getScope(node).references;

      if (
        references.some(
          (reference) => reference.identifier === node && reference.isValueReference !== false,
        )
      )
        report(node);
    },
    MemberExpression(node) {
      if (!names.has(memberName(node)) || !owners.has(node.object.name)) return;

      if (isGlobal(node.object)) report(node);
    },
    VariableDeclarator(node) {
      if (node.id.type !== 'ObjectPattern' || !owners.has(node.init?.name)) return;
      if (!isGlobal(node.init)) return;

      for (const property of node.id.properties) {
        const name = property.computed ? property.key?.value : property.key?.name;

        if (names.has(name)) report(property);
      }
    },
  };
}
