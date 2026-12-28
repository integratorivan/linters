import { readFileSync } from 'node:fs';
import { importSources } from './import-sources.mjs';
import { importTarget, modulePath, projectPath } from './module-paths.mjs';

const entries = JSON.parse(
  readFileSync(new URL('./feature-entries.json', import.meta.url), 'utf8'),
);

function featureOf(filename) {
  const relative = filename.replace(/^apps\/web\/src\//, '');
  if (relative === filename) return;
  if (/^pages\/[^/]+(?:\/|$)/.test(relative)) return relative.split('/').slice(0, 2).join('/');

  const feature = relative.split('/')[0];

  if (['feedback', 'workspace-team'].includes(feature)) return feature;
}

export const publicEntrypoints = {
  meta: {
    messages: {
      internal:
        'Внутренний файл фичи {{feature}}. Используй её публичный вход из scripts/lint/feature-entries.json.',
    },
  },
  create(context) {
    const origin = featureOf(projectPath(context.filename));

    return importSources(context, (node, source) => {
      const target = importTarget(context.filename, source);
      if (!target) return;

      const relative = modulePath(projectPath(target));
      const feature = featureOf(relative);
      if (!feature || feature === origin) return;

      const entry = relative.slice(`apps/web/src/${feature}`.length + 1) || '.';
      if (entries[feature]?.includes(entry)) return;

      context.report({ node, messageId: 'internal', data: { feature } });
    });
  },
};
