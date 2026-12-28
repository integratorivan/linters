function stableKey(node) {
  switch (node.type) {
    case 'Literal':
      return !node.regex;
    case 'Identifier':
      return true;
    case 'ChainExpression':
      return stableKey(node.expression);
    case 'MemberExpression':
      return !node.computed && stableKey(node.object);
    case 'LogicalExpression':
      return node.operator === '??' && stableKey(node.left) && stableKey(node.right);
    default:
      return false;
  }
}

function keyOf(child) {
  const attribute = child.openingElement?.attributes.find((prop) => prop.name?.name === 'key');
  const value = attribute?.value;
  return value?.expression ?? value;
}

export const siblingKeys = {
  meta: {
    messages: {
      duplicate:
        'У соседних элементов одинаковый key. Добавь к идентификатору сущности назначение элемента.',
    },
  },
  create(context) {
    return {
      'JSXElement, JSXFragment'(node) {
        if (node.children.length < 2) return;

        const seen = new Set();

        for (const child of node.children) {
          const key = keyOf(child);

          if (!key || !stableKey(key)) continue;

          const value =
            key.type === 'Literal'
              ? 'literal:' + String(key.value)
              : 'expression:' + context.sourceCode.getText(key);

          if (seen.has(value)) context.report({ node: key, messageId: 'duplicate' });

          seen.add(value);
        }
      },
    };
  },
};
