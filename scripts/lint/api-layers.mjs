import { importSources } from './import-sources.mjs';
import { importTarget, projectPath } from './module-paths.mjs';

function concrete(target) {
  return (
    /(?:^|\/)(?:[^/]*-)?(?:store|repo)(?:\.[cm]?[jt]s)?$/.test(target) || /\/db\//.test(target)
  );
}

function port(origin) {
  return /\/ports\//.test(origin) || /(?:^|\/)(?:[^/]*-)?port\.ts$/.test(origin);
}

export const apiLayers = {
  meta: {
    messages: {
      direction:
        'HTTP использует прикладной порт; порт не зависит от конкретного PostgreSQL store/repo. Сборка зависимостей принадлежит composition root.',
    },
  },
  create(context) {
    const origin = projectPath(context.filename);
    const http = /(?:^|\/)(?:[^/]*-)?routes\.ts$/.test(origin);
    return importSources(context, (node, source, types) => {
      const forbidden = port(origin) || (http && !types);

      if (source === 'pg' && forbidden) {
        context.report({ node, messageId: 'direction' });
        return;
      }

      const absolute = importTarget(context.filename, source);
      if (!absolute) return;

      const target = projectPath(absolute);

      if (!concrete(target)) return;

      if (forbidden) context.report({ node, messageId: 'direction' });
    });
  },
};
