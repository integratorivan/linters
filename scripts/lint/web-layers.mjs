import { globalReferences } from './global-references.mjs';
import { importSources } from './import-sources.mjs';
import { importTarget, projectPath } from './module-paths.mjs';

const transports = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource']);

function isUI(origin) {
  if (/\.[jt]sx$/.test(origin)) return true;
  return origin.startsWith('apps/web/src/components/') && !/[.-]model\.[jt]s$/.test(origin);
}

function violatesLayer(origin, target, source) {
  if (origin.startsWith('apps/web/src/api/'))
    return /^apps\/web\/src\/(?:pages|components|app)\//.test(target);
  if (!isUI(origin)) return false;
  return (
    target.startsWith('apps/web/src/api/') ||
    /^(?:axios|ky|undici|node-fetch|superagent)(?:\/|$)/.test(source)
  );
}

export const webLayers = {
  meta: {
    messages: {
      direction: 'Нарушена граница слоёв: перенеси зависимость в модель или слой работы с данными.',
      transport: 'Перенеси HTTP-запрос в src/api и вызывай его из модели.',
    },
  },
  create(context) {
    const origin = projectPath(context.filename);
    const names = isUI(origin) ? transports : new Set(['fetch']);
    const noTransport = isUI(origin) || origin.startsWith('apps/web/src/pages/');

    return {
      ...importSources(context, (node, source, types) => {
        if (types) return;

        const absolute = importTarget(context.filename, source);
        const target = absolute ? projectPath(absolute) : source;

        if (violatesLayer(origin, target, source)) context.report({ node, messageId: 'direction' });
      }),
      ...globalReferences(context, names, (node) => {
        if (noTransport) context.report({ node, messageId: 'transport' });
      }),
    };
  },
};
