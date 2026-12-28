import manifest from './package.json' with { type: 'json' };
import { ciE2eGroups, manualE2e } from './scripts/ci-e2e-plan.mjs';

const ciTests = Object.values(ciE2eGroups(manifest.scripts)).flatMap((groups) =>
  groups.flatMap((group) => group.files),
);

export default {
  compilers: {
    css: (text) =>
      Array.from(
        text.matchAll(/^\s*@import\s+(['"])([^'"]+)\1\s*;/gm),
        ([, , specifier]) => `import ${JSON.stringify(specifier)};`,
      ).join('\n'),
  },
  workspaces: {
    '.': {
      entry: [
        'scripts/ci-e2e.mjs',
        'scripts/check-staged-format.mjs',
        'scripts/oxlint-agent-hook.mjs',
        'scripts/reatom-node-test.mjs',
        'scripts/lint/astro.config.mjs',
        'scripts/quality/report.mjs',
        'scripts/quality/*.test.mjs',
        'scripts/*.test.mjs',
        'deploy/recovery-smoke.mjs',
        ...ciTests,
        ...manualE2e.map(([file]) => file),
      ],
      project: ['scripts/**/*.{js,mjs,ts,mts}', 'deploy/**/*.mjs'],
    },
    'apps/api': {
      entry: ['src/contracts/index.ts', 'src/*.test.ts'],
      project: ['src/**/*.ts'],
    },
    'apps/web': {
      entry: [
        'index.html',
        'test-support/dialog-overflow.jsx',
        '{src,test}/**/*.test.{mjs,ts,tsx}',
      ],
      project: ['{src,test,test-support}/**/*.{js,mjs,jsx,ts,tsx}'],
    },
    'apps/landing': {
      entry: ['test/*.test.ts'],
      project: ['src/**/*.{astro,css,js,ts,tsx}', 'test/**/*.ts'],
    },
    'packages/demos': {
      entry: ['src/**/*.test.mjs'],
      project: ['src/**/*.{css,mjs,ts,tsx}'],
    },
    'packages/time-format': {
      entry: ['test/*.test.mjs'],
      project: ['{src,test}/**/*.{ts,mjs}'],
    },
  },
};
