import { findBinding } from './bindings.mjs';

function staticString(node) {
  if (typeof node?.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0)
    return node.quasis[0].value.cooked;
}

function typeOnly(node) {
  if (node.importKind === 'type' || node.exportKind === 'type') return true;
  return (
    node.specifiers?.length > 0 &&
    node.specifiers.every((item) => item.importKind === 'type' || item.exportKind === 'type')
  );
}

export function importSources(context, check) {
  function source(node, value, types = false) {
    const text = staticString(value);

    if (text !== undefined) check(node, text, types);
  }

  return {
    'ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration'(node) {
      source(node, node.source, typeOnly(node));
    },
    ImportExpression(node) {
      source(node, node.source);
    },
    TSImportType(node) {
      source(node, node.source ?? node.argument?.literal, true);
    },
    TSExternalModuleReference(node) {
      source(node, node.expression, node.parent.importKind === 'type');
    },
    'CallExpression[callee.name="require"]'(node) {
      if (!findBinding(context.sourceCode, node.callee)) source(node, node.arguments[0]);
    },
  };
}
