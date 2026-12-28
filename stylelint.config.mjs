export default {
  extends: ['stylelint-config-recommended'],
  ignoreFiles: ['**/dist/**', '**/node_modules/**'],
  rules: {
    'at-rule-no-unknown': [
      true,
      { ignoreAtRules: ['apply', 'custom-variant', 'theme', 'utility', 'source', 'variant'] },
    ],
    'at-rule-prelude-no-invalid': null,
    'declaration-property-value-disallowed-list': [
      { '/^transition(-property)?$/i': [/(?:^|[\s,])all(?=[\s,]|$)/i] },
      { message: 'Укажи конкретные свойства перехода вместо all.' },
    ],
    'nesting-selector-no-missing-scoping-root': null,
    'no-invalid-position-declaration': null,
    'no-descending-specificity': null,
  },
};
