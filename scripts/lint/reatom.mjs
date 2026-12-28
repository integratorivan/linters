import upstream from '@reatom/eslint-plugin';
import { asyncRule } from './reatom-async.mjs';
import { fieldEditNow } from './reatom-field-edit.mjs';
import { coreExport } from './reatom-imports.mjs';
import { reactHooks } from './reatom-react-hooks.mjs';
import { asyncDataReset } from './reatom-reset.mjs';

const upstreamNaming = upstream.rules['unit-naming-rule'];
const unitFactories = new Set([
  'action',
  'atom',
  'computed',
  'effect',
  'reatomArray',
  'reatomBoolean',
  'reatomFieldSet',
  'reatomMap',
  'reatomNumber',
  'reatomRecord',
  'reatomSet',
  'reatomString',
]);

const unitNaming = {
  meta: upstreamNaming.meta,
  create(context) {
    const visitors = upstreamNaming.create(context);
    const factorySelector = Object.keys(visitors).find((selector) =>
      selector.startsWith('CallExpression['),
    );
    const checkName = visitors[factorySelector];

    delete visitors[factorySelector];

    return {
      ...visitors,
      CallExpression(node) {
        const factory = coreExport(context.sourceCode, node.callee);
        if (!unitFactories.has(factory)) return;

        if (node.arguments.length < 2) {
          context.report({ node, message: `Укажи имя при вызове ${factory} вторым аргументом.` });
          return;
        }

        checkName(node);
      },
    };
  },
};

export default {
  meta: { name: '@reatom' },
  rules: {
    'action-data-reset': asyncDataReset,
    'async-rule': asyncRule,
    'field-edit-now': fieldEditNow,
    'react-hooks': reactHooks,
    'unit-naming-rule': unitNaming,
  },
};
