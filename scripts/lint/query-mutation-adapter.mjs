function propertyName(property) {
  if (property.type !== 'Property') return;
  if (property.key.type === 'Literal') return property.key.value;
  if (!property.computed) return property.key.name;
}

export const queryMutationAdapter = {
  meta: {
    messages: {
      commands: 'Открой именованные команды модели Reatom. Читай pending и error у команды.',
    },
  },
  create(context) {
    return {
      ObjectExpression(node) {
        const keys = node.properties.map(propertyName);

        if (keys.includes('mutate') && keys.includes('mutateAsync')) {
          context.report({ node, messageId: 'commands' });
        }
      },
    };
  },
};
