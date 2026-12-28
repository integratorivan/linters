import { findBinding, memberName } from './bindings.mjs';

const reactEntrypoint = /^@reatom\/(?:react|npm-react)(?:\/|$)/;
const hookName = /^use(?:[A-Z0-9]|$)/;

function isReatomReact(source) {
  return typeof source === 'string' && reactEntrypoint.test(source);
}

function nameOf(node) {
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0)
    return node.quasis[0].value.cooked;
  return node?.name ?? node?.value;
}

function selectedExports(node) {
  if (node.type === 'ImportExpression' && node.parent.type !== 'AwaitExpression') return;

  const value = node.parent.type === 'AwaitExpression' ? node.parent : node;
  const parent = value.parent;
  if (parent.type === 'MemberExpression' && parent.object === value) {
    return [memberName(parent)];
  }
  if (parent.type !== 'VariableDeclarator' || parent.id.type !== 'ObjectPattern') return;
  return parent.id.properties.map((property) => {
    if (property.type !== 'Property') return;
    return property.computed ? property.key.value : nameOf(property.key);
  });
}

export const reactHooks = {
  meta: {
    messages: {
      hook: 'Вместо {{name}} используй reatomComponent или reatomFactoryComponent, читай атомы при рендере и связывай обработчики через wrap.',
      namespace: 'Выбирай именованные экспорты Reatom React, чтобы исключить доступ к хукам.',
    },
  },
  create(context) {
    function checkExport(node, name) {
      if (typeof name !== 'string' || name === 'default') {
        context.report({ node, messageId: 'namespace' });

        return;
      }

      if (hookName.test(name)) context.report({ node, messageId: 'hook', data: { name } });
    }

    function checkLoader(node, source) {
      if (!isReatomReact(source)) return;

      const names = selectedExports(node);

      if (!names || names.includes(undefined)) {
        context.report({ node, messageId: 'namespace' });

        return;
      }

      for (const name of new Set(names)) checkExport(node, name);
    }

    return {
      ImportDeclaration(node) {
        if (!isReatomReact(node.source.value) || node.importKind === 'type') return;

        for (const specifier of node.specifiers) {
          if (specifier.importKind === 'type') continue;

          checkExport(specifier, nameOf(specifier.imported));
        }
      },
      ExportNamedDeclaration(node) {
        if (!isReatomReact(node.source?.value) || node.exportKind === 'type') return;

        for (const specifier of node.specifiers) {
          if (specifier.exportKind !== 'type') checkExport(specifier, nameOf(specifier.local));
        }
      },
      ExportAllDeclaration(node) {
        if (isReatomReact(node.source.value) && node.exportKind !== 'type') checkExport(node);
      },
      ImportExpression(node) {
        checkLoader(node, nameOf(node.source));
      },
      TSExternalModuleReference(node) {
        if (isReatomReact(node.expression.value) && node.parent.importKind !== 'type')
          checkExport(node);
      },
      'CallExpression[callee.name="require"]'(node) {
        if (!findBinding(context.sourceCode, node.callee))
          checkLoader(node, nameOf(node.arguments[0]));
      },
    };
  },
};
