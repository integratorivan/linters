function conditionCount(node) {
  if (node.type === 'UnaryExpression' && node.operator === '!')
    return conditionCount(node.argument);
  if (node.type !== 'LogicalExpression') return 1;
  if (node.operator === '&&' || node.operator === '||')
    return conditionCount(node.left) + conditionCount(node.right);
  return 1;
}

function renderGuard(node, includeOr = false) {
  let count = 0;
  let value = node;

  while (
    value.type === 'LogicalExpression' &&
    (value.operator === '&&' || (includeOr && value.operator === '||'))
  ) {
    count += conditionCount(value.left);
    value = value.right;
  }

  return { count, value };
}

function isFunction(node) {
  return ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(
    node.type,
  );
}

function isInMarkup(node) {
  let insideFunction = false;

  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.type === 'VariableDeclarator' || parent.type === 'ExpressionStatement') return false;

    if (isFunction(parent)) insideFunction = true;

    if (parent.type === 'JSXSpreadAttribute') return !insideFunction;
    if (parent.type === 'JSXExpressionContainer')
      return !insideFunction || parent.parent.type !== 'JSXAttribute';
  }

  return false;
}

function isDirectTernaryBranch(node) {
  const parent = node.parent;
  if (parent.type !== 'ConditionalExpression') return false;
  return node === parent.consequent || node === parent.alternate;
}

function isNestedBeyondDirectBranch(node) {
  if (isDirectTernaryBranch(node)) return false;

  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isFunction(parent)) return false;
    if (parent.type === 'ConditionalExpression') return true;
  }

  return false;
}

function isRightSideGuard(node, hasMarkup) {
  const parent = node.parent;
  if (parent.type !== 'LogicalExpression' || parent.right !== node) return false;
  if (parent.operator === '&&') return true;
  return hasMarkup && parent.operator === '||';
}

export const readableConditions = {
  meta: {
    messages: {
      complexCondition: 'Вынеси сложное условие в именованное значение.',
      complexIfTest: 'Вынеси сложное условие if в именованное значение.',
      markupTernary: 'Вынеси тернарное выражение из разметки.',
      nestedTernary: 'Разбери вложенное тернарное выражение через ранние возвраты.',
    },
  },
  create(context) {
    return {
      'LogicalExpression, UnaryExpression'(node) {
        const container = node.parent.type === 'JSXExpressionContainer';
        let { count, value } = renderGuard(node, true);
        const hasMarkup = value.type === 'JSXElement' || value.type === 'JSXFragment';

        if (!hasMarkup) ({ count, value } = renderGuard(node));

        if (!container && !hasMarkup) return;
        if (isRightSideGuard(node, hasMarkup)) return;

        const prop = container && node.parent.parent.type === 'JSXAttribute';
        const isConditionalChild = count && !prop;

        if (hasMarkup || isConditionalChild) {
          if (count >= 3) context.report({ node, messageId: 'complexCondition' });
          return;
        }

        if (prop && conditionCount(node) >= 3)
          context.report({ node, messageId: 'complexCondition' });
      },
      ConditionalExpression(node) {
        if (isInMarkup(node)) context.report({ node, messageId: 'markupTernary' });
        if (isNestedBeyondDirectBranch(node)) context.report({ node, messageId: 'nestedTernary' });
      },
      IfStatement(node) {
        if (conditionCount(node.test) >= 3)
          context.report({ node: node.test, messageId: 'complexIfTest' });
      },
    };
  },
};
