const names = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'variant',
  caseFirst: 'upper',
});

function memberName(member) {
  const key = member.key ?? member.id;
  if (member.computed || !key) return;
  return key.name ?? key.value?.toString();
}

function isOutOfOrder(previous, current) {
  if (Boolean(previous.optional) !== Boolean(current.optional)) return previous.optional;
  return names.compare(memberName(previous), memberName(current)) > 0;
}

export const typeDeclarations = {
  meta: {
    messages: {
      name: 'Используй PascalCase для имени типа.',
      order:
        'Сначала обязательные поля, затем необязательные; внутри группы сортируй имена с учётом регистра и чисел.',
    },
  },
  create(context) {
    function checkOrder(members) {
      let previous;

      for (const member of members) {
        if (!memberName(member)) {
          previous = undefined;
          continue;
        }

        if (previous && isOutOfOrder(previous, member))
          context.report({ node: member, messageId: 'order' });
        previous = member;
      }
    }

    return {
      'TSInterfaceDeclaration, TSTypeAliasDeclaration, TSEnumDeclaration'(node) {
        if (!/^[A-Z][a-zA-Z0-9]*$/.test(node.id.name))
          context.report({ node: node.id, messageId: 'name' });
      },
      TSInterfaceBody(node) {
        checkOrder(node.body);
      },
      TSEnumBody(node) {
        if (node.members.every((member) => typeof member.initializer?.value === 'string'))
          checkOrder(node.members);
      },
    };
  },
};
