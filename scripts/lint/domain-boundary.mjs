import { globalReferences } from './global-references.mjs';
import { importSources } from './import-sources.mjs';
import { importTarget, projectPath } from './module-paths.mjs';

const environment = new Set([
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'process',
]);

function allowedDependency(filename, source, types) {
  const target = importTarget(filename, source);
  const domain = projectPath(filename).match(/^apps\/(?:api|web)\/src\/domain\//)?.[0];
  if (target) return projectPath(target).startsWith(domain);
  if (source === '@atlasfactory/api-contracts') return types;
  if (source === '@atlasfactory/time-format') return true;
  return /\.test\.[cm]?[jt]s$/.test(filename) && /^node:(?:test|assert(?:\/strict)?)$/.test(source);
}

export const domainBoundary = {
  meta: {
    messages: {
      dependency:
        'Домен зависит только от домена, чистых пакетов и типов контрактов. Передай данные снаружи.',
      environment:
        'Домен не обращается к сети, DOM, хранилищу и окружению процесса. Передай данные аргументом.',
    },
  },
  create(context) {
    if (!/^apps\/(?:api|web)\/src\/domain\//.test(projectPath(context.filename))) return {};

    return {
      ...importSources(context, (node, source, types) => {
        if (!allowedDependency(context.filename, source, types))
          context.report({ node, messageId: 'dependency' });
      }),
      ...globalReferences(context, environment, (node) => {
        context.report({ node, messageId: 'environment' });
      }),
    };
  },
};
