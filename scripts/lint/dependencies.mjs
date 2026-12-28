import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifests = new Map();

function manifestFor(file) {
  const parts = file.split('/');
  const workspace = ['apps', 'packages'].includes(parts[0]) ? parts.slice(0, 2).join('/') : '.';

  if (!manifests.has(workspace))
    manifests.set(
      workspace,
      JSON.parse(readFileSync(path.join(root, workspace, 'package.json'), 'utf8')),
    );

  return manifests.get(workspace);
}

function packageName(source) {
  if (typeof source !== 'string') return;

  const isExternalPackage =
    /^(?:@[\w-]+\/|[\w-])/.test(source) && !source.includes(':') && !isBuiltin(source);
  if (!isExternalPackage) return;
  return source
    .split('/')
    .slice(0, source.startsWith('@') ? 2 : 1)
    .join('/');
}

export const declaredDependency = {
  meta: {
    messages: {
      missing:
        'Объяви {{name}} в package.json использующего workspace (runtime-пакеты — в dependencies).',
    },
  },
  create(context) {
    const file = path.relative(root, context.filename).split(path.sep).join('/');
    const manifest = manifestFor(file);
    const production =
      /^(?:apps|packages)\/[^/]+\/src\//.test(file) &&
      !/\.(?:test|spec)\.[^.]+$/.test(file) &&
      file !== 'apps/api/src/migrations/snapshot.ts';

    function check(node, source, typeOnly = false) {
      const name = packageName(source);
      if (!name || name === manifest.name) return;

      const hasRuntimeDeclaration =
        manifest.dependencies?.[name] ||
        manifest.peerDependencies?.[name] ||
        manifest.optionalDependencies?.[name];
      if (hasRuntimeDeclaration) return;

      const allowsDevDependency = !production || typeOnly;
      if (allowsDevDependency && manifest.devDependencies?.[name]) return;

      context.report({ node, messageId: 'missing', data: { name } });
    }

    return {
      'ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration'(node) {
        check(
          node,
          node.source?.value,
          node.importKind === 'type' ||
            node.exportKind === 'type' ||
            (node.specifiers?.length > 0 &&
              node.specifiers.every(
                (item) => item.importKind === 'type' || item.exportKind === 'type',
              )),
        );
      },
      ImportExpression(node) {
        check(node, node.source.value);
      },
      'CallExpression[callee.name="require"]'(node) {
        check(node, node.arguments[0]?.value);
      },
    };
  },
};
