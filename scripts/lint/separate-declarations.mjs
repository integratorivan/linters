function isStaticData(expression) {
  if (!expression) return false;

  switch (expression.type) {
    case 'Literal':
    case 'ObjectExpression':
    case 'ArrayExpression':
      return true;
    case 'TemplateLiteral':
      return expression.expressions.length === 0;
    case 'UnaryExpression':
      return isStaticData(expression.argument);
    case 'BinaryExpression':
      return isStaticData(expression.left) && isStaticData(expression.right);
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return isStaticData(expression.expression);
    default:
      return false;
  }
}

export const separateDeclarations = {
  meta: {
    messages: {
      type: 'Вынеси объявление типа в соседний *.types.ts и подключи через import type. API-типы импортируй из @atlasfactory/api-contracts.',
      constant: 'Вынеси константу модуля в соседний *.constants.ts.',
    },
  },
  create(context) {
    return {
      'TSTypeAliasDeclaration, TSInterfaceDeclaration, TSEnumDeclaration'(node) {
        context.report({ node: node.id, messageId: 'type' });
      },
      'Program > VariableDeclaration[kind="const"], Program > ExportNamedDeclaration > VariableDeclaration[kind="const"]'(
        node,
      ) {
        for (const declaration of node.declarations) {
          if (isStaticData(declaration.init))
            context.report({ node: declaration.id, messageId: 'constant' });
        }
      },
    };
  },
};
