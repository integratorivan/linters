# AtlasFactory Quality & Linters Kit

Точный снимок («как есть», без переделки конфигов) контура статического анализа, кастомных AST-правил, форматирования, Git- и агентских хуков, метрик и инженерных практик из проекта **AtlasFactory** — упакованный с исполняемыми CLI-тестами (`npm test`) для изучения и переиспользования в любых проектах.

## Навигация по разделам

| Раздел                                     | Что внутри                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **[Frontend](./frontend/README.md)**       | Oxlint (React, `jsx-a11y`, Reatom v1001, слои `web-layers`, публичные входы фич `public-entrypoints`, `separate-declarations`, `sibling-keys`, `api-boundary`), Stylelint (Tailwind v4 + запрет `transition: all`), ESLint для Astro, Oxfmt, React Doctor, эталонный `tsconfig`                                         |
| **[Backend](./backend/README.md)**         | Oxlint (type-aware TypeScript, пороги сложности, `domain-boundary`, `api-layers`, `no-manual-transaction`, `no-await-assertion`, `declared-dependency`), типовые контракты HTTP и транзакционного аудита (`typed-route.ts`, `commands.ts`), неизменность SQL-миграций, `meaningful-test`, Stryker, эталонный `tsconfig` |
| **[Наши практики](./practices/README.md)** | Философия Harness Engineering, защита от закона Гудхарта, какие правила мы сознательно удалили, процесс `NIT_REVIEW.md`, агентские хуки (Claude Code / Codex), Git-хуки, тихий раннер `run-silent`, локальные метрики и полные документы (`AGENTS.md`, `NIT_REVIEW.md`, `docs/lint/*`)                                  |

---

## Быстрый старт (проверить, что всё работает)

Требуется **Node.js >= 22**.

```bash
npm ci
npm test
```

`npm test` запускает **8 наборов реальных CLI-тестов** (поднимает установленные `oxlint`, `stylelint`, `oxfmt`, `tsc` и реальные временные Git-репозитории):

| Тест                                                                             | Что проверяет                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`scripts/architecture-lint.test.mjs`](./scripts/architecture-lint.test.mjs)     | Все архитектурные правила `atlas/*`, type-aware `switch-exhaustiveness-check`, пороги сложности (и в `.oxlintrc.json`, и в `complexity.json`), `readable-conditions`, `sibling-keys`, `meaningful-test` |
| [`scripts/reatom-lint.test.mjs`](./scripts/reatom-lint.test.mjs)                 | Все правила `@reatom/*`, конфигурируемый `@reatom/field-edit-now`, запрет React state/effect хуков и `nanostores`/`@tanstack/react-query`                                                               |
| [`scripts/stylelint.test.mjs`](./scripts/stylelint.test.mjs)                     | Stylelint CLI: запрет `transition: all` / `transition-property: all` и разрешение конкретных свойств и CSS-переменных                                                                                   |
| [`scripts/http-contracts-lint.test.mjs`](./scripts/http-contracts-lint.test.mjs) | Реальная компиляция TypeScript для `registerTypedRoute` (`LoginRoute`/`RegisterRoute`) и транзакционного аудита через `CommandContext` (`ReadStores<D>` / `AuditReader`)                                |
| [`scripts/migration-history.test.mjs`](./scripts/migration-history.test.mjs)     | Реальный Git-репозиторий: запрет правки/удаления/переименования SQL-миграций, проверка непрерывности нумерации, выбор базового коммита                                                                  |
| [`scripts/quality-gates.test.mjs`](./scripts/quality-gates.test.mjs)             | E2E-тест `check-changed.mjs`, агентского хука `oxlint-agent-hook.mjs`, `.githooks/pre-push` с настоящим bare remote, приватных локальных метрик и `quality:feedback`                                    |
| [`scripts/check-staged-format.test.mjs`](./scripts/check-staged-format.test.mjs) | E2E-тест `pre-commit` проверки форматирования именно staged-версий файлов через `git checkout-index`                                                                                                    |
| [`scripts/run-silent.test.mjs`](./scripts/run-silent.test.mjs)                   | Тест тихого раннера `run-silent.mjs` (сжатие вывода зелёных шагов, head+tail при ошибке, кириллица на границе UTF-8, завершение дерева процессов по сигналам, `VERBOSE=1`)                              |

---

## Стек инструментов (точный снимок)

| Инструмент                         | Версия                    | Конфиг                                                                                                                                           | Роль                                                                                                            |
| ---------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **Oxlint** + **oxlint-tsgolint**   | `1.94.0` / `7.0.2007`     | [`.oxlintrc.json`](./.oxlintrc.json)                                                                                                             | Основной линтер JS/TS/JSX/TSX + type-aware правила + кастомные JS-плагины (`atlas/*`, `@reatom/*`, `sonarjs/*`) |
| **Oxfmt**                          | `0.79.0`                  | [`.oxfmtrc.json`](./.oxfmtrc.json)                                                                                                               | Форматирование кода + детерминированная сортировка импортов (`singleQuote: true`, `printWidth: 100`)            |
| **Stylelint**                      | `17.16.0`                 | [`stylelint.config.mjs`](./stylelint.config.mjs)                                                                                                 | Проверка CSS с поддержкой директив Tailwind v4 и запретом `transition: all`                                     |
| **ESLint** (`astro-eslint-parser`) | `9.39.5`                  | [`scripts/lint/astro.config.mjs`](./scripts/lint/astro.config.mjs)                                                                               | Проверка `.astro`-файлов правилами `atlas/readable-conditions` и `no-nested-ternary`                            |
| **eslint-plugin-sonarjs**          | `4.2.3`                   | [`.oxlintrc.json`](./.oxlintrc.json), [`scripts/quality/complexity.json`](./scripts/quality/complexity.json)                                     | `sonarjs/cognitive-complexity` (порог 15) и `sonarjs/no-duplicated-branches` через JS-плагин Oxlint             |
| **@reatom/eslint-plugin**          | `1000.0.0-alpha.2`        | [`scripts/lint/reatom.mjs`](./scripts/lint/reatom.mjs)                                                                                           | База для `@reatom/unit-naming-rule`, дополненная кастомными правилами для Reatom v1001                          |
| **TypeScript**                     | `5.9.3`                   | [`frontend/tsconfig.reference.json`](./frontend/tsconfig.reference.json), [`backend/tsconfig.reference.json`](./backend/tsconfig.reference.json) | Строгая типизация (`strict: true`), проверка HTTP-контрактов                                                    |
| **Knip**                           | `6.48.0` (внешний сканер) | [`knip.config.mjs`](./knip.config.mjs)                                                                                                           | Поиск неиспользуемых файлов, экспортов и зависимостей                                                           |
| **jscpd**                          | `5.4.3` (внешний сканер)  | [`.jscpd.json`](./.jscpd.json)                                                                                                                   | Поиск дубликатов кода (отдельно логика, компоненты, стили)                                                      |
| **React Doctor**                   | `0.9.23` (внешний сканер) | [`scripts/quality/scanners.mjs`](./scripts/quality/scanners.mjs)                                                                                 | Периодический аудит React-проектов                                                                              |
| **Stryker**                        | `10.1.1` (внешний сканер) | [`stryker.config.json`](./stryker.config.json), [`scripts/quality/stryker.config.json`](./scripts/quality/stryker.config.json)                   | Мутационное тестирование критических доменных правил                                                            |

---

## Матрица переиспользования: что брать в любой проект

Все правила и скрипты делятся на три уровня переносимости:

### 1. Универсальные (копируются в любой TS / JS / React / Node проект без изменений)

- **Базовый Oxlint** ([`.oxlintrc.json`](./.oxlintrc.json)): `eqeqeq`, `no-var`, `prefer-const`, `no-else-return`, `no-nested-ternary`, `oxc/no-accumulating-spread`, `sonarjs/no-duplicated-branches`, `no-warning-comments` (`todo`/`fixme`), `no-unused-vars`, `typescript/no-explicit-any`, `typescript/consistent-type-imports`, `import/no-duplicates`, `import/no-self-import`, `import/no-cycle`, `react/rules-of-hooks`, `react/exhaustive-deps`.
- **Type-aware и пороги сложности** ([`.oxlintrc.json`](./.oxlintrc.json), [`scripts/quality/complexity.json`](./scripts/quality/complexity.json)): `typescript/no-floating-promises`, `typescript/no-misused-promises`, `typescript/no-unsafe-*`, `typescript/switch-exhaustiveness-check` (`considerDefaultExhaustiveForUnions: false`), `max-depth: 4`, `sonarjs/cognitive-complexity: 15`, `complexity: 20` (`modified`).
- **Кастомные универсальные AST-правила**:
  - `atlas/readable-conditions` ([`scripts/lint/readable-conditions.mjs`](./scripts/lint/readable-conditions.mjs)) — запрет >= 3 условий в `if`/JSX, тернарников в разметке и вложенных тернарников.
  - `atlas/sibling-keys` ([`scripts/lint/sibling-keys.mjs`](./scripts/lint/sibling-keys.mjs)) — запрет дублирующихся `key` у прямых JSX-соседей.
  - `atlas/type-declarations` ([`scripts/lint/type-declarations.mjs`](./scripts/lint/type-declarations.mjs)) — PascalCase для имён типов и детерминированный порядок полей (обязательные -> опциональные, алфавит).
  - `atlas/meaningful-test` ([`scripts/lint/meaningful-test.mjs`](./scripts/lint/meaningful-test.mjs)) — запрет пустых `node:test` и тривиально истинных `assert.equal(x, x)` / `assert.ok(true)`.
  - `atlas/no-await-assertion` ([`scripts/lint/backend-transactions.mjs`](./scripts/lint/backend-transactions.mjs)) — запрет `(await fn())!`.
- **Форматирование и CSS**: [`.oxfmtrc.json`](./.oxfmtrc.json), [`stylelint.config.mjs`](./stylelint.config.mjs).
- **Инфраструктура быстрого цикла**:
  - [`scripts/check-changed.mjs`](./scripts/check-changed.mjs) + [`scripts/check-files.mjs`](./scripts/check-files.mjs) + [`scripts/check-base.mjs`](./scripts/check-base.mjs)
  - [`scripts/check-staged-format.mjs`](./scripts/check-staged-format.mjs) + [`.githooks/pre-commit`](./.githooks/pre-commit)
  - [`scripts/install-git-hooks.mjs`](./scripts/install-git-hooks.mjs)
  - [`scripts/oxlint-agent-hook.mjs`](./scripts/oxlint-agent-hook.mjs) + [`.claude/settings.json`](./.claude/settings.json) + [`.codex/hooks.json`](./.codex/hooks.json)
  - [`scripts/run-silent.mjs`](./scripts/run-silent.mjs)
  - [`scripts/quality/history.mjs`](./scripts/quality/history.mjs) + [`scripts/quality/metrics.mjs`](./scripts/quality/metrics.mjs)

### 2. Архитектурные (копируются + подстраиваются пути папок в 2–5 строках)

- `atlas/domain-boundary` ([`scripts/lint/domain-boundary.mjs`](./scripts/lint/domain-boundary.mjs)) — чистый домен без фреймворков, сети, DOM и `process`.
- `atlas/web-layers` ([`scripts/lint/web-layers.mjs`](./scripts/lint/web-layers.mjs)) — UI не ходит напрямую в `fetch`/HTTP-клиенты и слой `api/`.
- `atlas/api-layers` ([`scripts/lint/api-layers.mjs`](./scripts/lint/api-layers.mjs)) — роуты не импортируют `store`/`repo`/`db`/`pg`, порты не зависят от реализаций.
- `atlas/api-boundary` ([`scripts/lint/project.mjs`](./scripts/lint/project.mjs)) — фронтенд импортирует только `import type` из пакета контрактов и не тянет runtime бэкенда.
- `atlas/public-entrypoints` ([`scripts/lint/public-entrypoints.mjs`](./scripts/lint/public-entrypoints.mjs) + [`feature-entries.json`](./scripts/lint/feature-entries.json)) — явный публичный API фич.
- `atlas/declared-dependency` ([`scripts/lint/dependencies.mjs`](./scripts/lint/dependencies.mjs)) — каждый workspace явно объявляет свои runtime-зависимости.
- `atlas/separate-declarations` ([`scripts/lint/separate-declarations.mjs`](./scripts/lint/separate-declarations.mjs)) — типы в `*.types.ts`, статические константы в `*.constants.ts`.
- **Неизменность SQL-миграций**: [`scripts/migration-history.mjs`](./scripts/migration-history.mjs) + [`scripts/check-migrations.mjs`](./scripts/check-migrations.mjs) + [`.githooks/pre-push`](./.githooks/pre-push).

### 3. Стек-специфичные (берите, если используете тот же стек)

- **Reatom v1001**: [`scripts/lint/reatom.mjs`](./scripts/lint/reatom.mjs), `reatom-async.mjs`, `reatom-field-edit.mjs` (с опцией `components`), `reatom-react-hooks.mjs`, `reatom-reset.mjs` + блок `no-restricted-imports`/`no-restricted-properties` в [`.oxlintrc.json`](./.oxlintrc.json).
- **PostgreSQL + Fastify**: `atlas/no-manual-transaction` + типовые контракты `apps/api/src/typed-route.ts` и `apps/api/src/commands.ts` (`ReadStores<D>` / `AuditReader`).
- **Astro**: [`scripts/lint/astro.config.mjs`](./scripts/lint/astro.config.mjs).

---

## Как внедрить в другой проект за 5 минут

### Вариант A: Минимальный универсальный набор (любой TS/React/Node проект)

1. Установите зависимости:
   ```bash
   npm i -D oxlint oxlint-tsgolint oxfmt eslint-plugin-sonarjs stylelint stylelint-config-recommended
   ```
2. Скопируйте [`.oxlintrc.json`](./.oxlintrc.json), [`.oxfmtrc.json`](./.oxfmtrc.json), [`stylelint.config.mjs`](./stylelint.config.mjs) и нужные правила из [`scripts/lint/`](./scripts/lint/).
3. В `.oxlintrc.json` уберите ненужные `overrides` (например, блок `@reatom/*` или `apps/api/*`, если у вас другой стек) и поправьте пути `files` под вашу структуру (`src/**/*` вместо `apps/{api,web}/src/**/*`).
4. Подключите Git- и агентские хуки: скопируйте `.githooks/`, `.claude/settings.json`, `.codex/hooks.json` и `scripts/check-*.mjs`, `scripts/oxlint-agent-hook.mjs`, `scripts/install-git-hooks.mjs`, `scripts/quality/history.mjs`, `scripts/quality/metrics.mjs`.
5. Добавьте в `package.json`:
   ```json
   {
     "scripts": {
       "prepare": "node scripts/install-git-hooks.mjs",
       "lint:code": "oxlint --type-aware --deny-warnings -f agent",
       "lint:styles": "stylelint \"src/**/*.css\"",
       "format": "oxfmt --write",
       "format:check": "oxfmt --check",
       "check:files": "node scripts/check-changed.mjs --files",
       "check:changed": "node scripts/check-changed.mjs",
       "quality:metrics": "node scripts/quality/metrics.mjs",
       "quality:feedback": "node scripts/quality/metrics.mjs feedback"
     }
   }
   ```

### Вариант B: Полный контур (монорепозиторий с Frontend + Backend + AI-агентами)

1. Пройдите чеклисты из **[Frontend](./frontend/README.md)** и **[Backend](./backend/README.md)**.
2. Скопируйте **[`practices/AGENTS.md`](./practices/AGENTS.md)** и **[`practices/NIT_REVIEW.md`](./practices/NIT_REVIEW.md)** в корень своего проекта и адаптируйте под ваши домены и команды.
3. Добавьте CLI-тесты на каждое ваше кастомное правило по образцу [`scripts/architecture-lint.test.mjs`](./scripts/architecture-lint.test.mjs).

### Вариант C: Подключение через AI-агента

Если вы работаете с Claude Code, Codex или другим AI-агентом, достаточно дать ему задачу:

> Изучи контур качества из `https://github.com/integratorivan/linters` (`README.md`, `frontend/README.md`, `backend/README.md`, `practices/README.md`). Перенеси в наш проект подходящие конфиги (`.oxlintrc.json`, `.oxfmtrc.json`, `stylelint.config.mjs`), нужные кастомные правила из `scripts/lint/`, Git- и агентские хуки, и адаптируй пути и стек (убери неиспользуемые блоки, например Reatom/Astro/Fastify, если их нет в проекте). После переноса прогони `npm run lint` и `npm run format:check`.

---

## Структура репозитория

```text
.
├── README.md                              # Эта страница — общая карта и быстрый старт
├── frontend/
│   ├── README.md                          # Полный справочник правил фронтенда + адаптация
│   └── tsconfig.reference.json            # Эталонный tsconfig фронтенда (apps/web)
├── backend/
│   ├── README.md                          # Полный справочник правил бэкенда + адаптация
│   └── tsconfig.reference.json            # Эталонный tsconfig бэкенда (apps/api)
├── practices/
│   ├── README.md                          # Наши инженерные практики и Harness Engineering
│   ├── AGENTS.md                          # Точный снимок инструкций для AI-агентов
│   ├── NIT_REVIEW.md                      # Журнал разбора спорных правил (15 реальных кейсов)
│   ├── lint-feedback.md                   # Граница автоматизации и локальные метрики
│   ├── architecture-and-complexity.md     # Границы модулей и пороги сложности SonarJS
│   └── backend-boundaries.md              # Границы API и неизменность SQL-миграций
├── .oxlintrc.json                         # Точный конфиг Oxlint + tsgolint + JS-плагины
├── .oxfmtrc.json                          # Точный конфиг Oxfmt + сортировка импортов
├── stylelint.config.mjs                   # Точный конфиг Stylelint (Tailwind v4)
├── knip.config.mjs                        # Точный конфиг Knip (поиск мёртвого кода)
├── .jscpd.json                            # Точный конфиг jscpd (поиск дубликатов)
├── stryker.config.json                    # Точный конфиг Stryker (мутационное тестирование)
├── .githooks/                             # pre-commit и pre-push хуки
├── .claude/settings.json                  # PostToolUse хук для Claude Code
├── .codex/hooks.json                      # PostToolUse хук для Codex
├── scripts/
│   ├── lint/                              # Все кастомные JS-плагины Oxlint (atlas/*, @reatom/*) и Astro ESLint
│   ├── quality/                           # Метрики, история проверок, отчёт сканеров, complexity.json
│   ├── fixtures/oxlint.mjs                # Хелпер запуска Oxlint CLI в тестах
│   ├── check-*.mjs                        # Инкрементальные проверки, staged-format, миграции
│   ├── oxlint-agent-hook.mjs              # Хук агента для проверки одного файла после правки
│   ├── install-git-hooks.mjs              # Безопасная установка core.hooksPath=.githooks
│   ├── run-silent.mjs                     # Тихий раннер для check/test
│   ├── ci-checks.sh                       # Эталонный скрипт CI-проверок
│   └── *.test.mjs                         # 8 наборов реальных CLI-тестов правил и хуков
└── apps/ & packages/                      # Минимальные манифесты и фикстуры для запуска npm test
```
