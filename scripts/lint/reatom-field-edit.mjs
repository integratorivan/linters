import { coreExport, localCallback } from './reatom-imports.mjs';

const baseTextFields = ['input', 'textarea'];
const choiceTypes = new Set(['checkbox', 'radio', 'range', 'file', 'color', 'hidden']);

function attribute(element, name) {
  return element.attributes.find(
    (attr) =>
      attr.type === 'JSXAttribute' && attr.name.type === 'JSXIdentifier' && attr.name.name === name,
  );
}

function isTextField(element, textFields) {
  if (element.name.type !== 'JSXIdentifier' || !textFields.has(element.name.name)) return false;
  if (!attribute(element, 'value')) return false;

  const type = attribute(element, 'type')?.value;
  return !(type?.type === 'Literal' && choiceTypes.has(type.value));
}

function isWrapCall(sourceCode, node) {
  return node?.type === 'CallExpression' && coreExport(sourceCode, node.callee) === 'wrap';
}

function isWrappedCall(sourceCode, node) {
  if (node.type !== 'CallExpression') return false;
  return isWrapCall(sourceCode, localCallback(sourceCode, node.callee));
}

function callsWrapped(sourceCode, node) {
  if (!node || typeof node !== 'object') return false;
  if (isWrappedCall(sourceCode, node)) return true;

  return Object.entries(node).some(([key, child]) => {
    if (key === 'parent') return false;
    if (Array.isArray(child)) return child.some((item) => callsWrapped(sourceCode, item));
    return child?.type ? callsWrapped(sourceCode, child) : false;
  });
}

function editsLate(sourceCode, handler) {
  if (isWrapCall(sourceCode, handler)) return true;
  if (isWrapCall(sourceCode, localCallback(sourceCode, handler))) return true;

  const isInline =
    handler.type === 'ArrowFunctionExpression' || handler.type === 'FunctionExpression';
  return isInline && callsWrapped(sourceCode, handler.body);
}

export const fieldEditNow = {
  meta: {
    schema: [
      {
        type: 'object',
        properties: {
          components: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      late: 'Связывай ввод в контролируемое поле через editNow из lib/edit-now: после wrap поле обновится позже события, и курсор прыгнет в конец.',
    },
  },
  create(context) {
    const extra = context.options?.[0]?.components ?? [];
    const textFields = new Set([...baseTextFields, ...extra]);

    return {
      JSXOpeningElement(element) {
        if (!isTextField(element, textFields)) return;

        const handler = attribute(element, 'onChange')?.value?.expression;

        if (handler && editsLate(context.sourceCode, handler))
          context.report({ node: handler, messageId: 'late' });
      },
    };
  },
};
