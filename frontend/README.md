# Frontend: линтеры, правила и границы слоёв

Этот раздел собирает всё, что охраняет качество фронтенда в AtlasFactory: Oxlint (TypeScript type-aware, React, `jsx-a11y`, кастомные правила `atlas/*` и `@reatom/*`), Stylelint для CSS/Tailwind v4, ESLint для Astro, Oxfmt и периодический аудит React Doctor.

> Все правила ниже взяты из [`.oxlintrc.json`](../.oxlintrc.json), [`stylelint.config.mjs`](../stylelint.config.mjs), [`.oxfmtrc.json`](../.oxfmtrc.json) и [`scripts/lint/`](../scripts/lint/) «как есть» и проверяются реальными CLI-тестами в [`scripts/architecture-lint.test.mjs`](../scripts/architecture-lint.test.mjs), [`scripts/reatom-lint.test.mjs`](../scripts/reatom-lint.test.mjs) и [`scripts/stylelint.test.mjs`](../scripts/stylelint.test.mjs).

---

## 1. Универсальные правила (подходят для любого React / TS фронтенда)

### Базовый Oxlint + TypeScript type-aware

| Правило                                                                                                                  | Зачем нужно                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `typescript/no-explicit-any`                                                                                             | Запрещает `any`; неизвестные входы сужаем из `unknown`.                                                   |
| `typescript/consistent-type-imports`                                                                                     | Явный `import type` — помогает tree-shaking и не тянет runtime-зависимости.                               |
| `typescript/no-floating-promises`                                                                                        | Ловит забытый `await` / `.catch()` у асинхронных вызовов.                                                 |
| `typescript/no-misused-promises`                                                                                         | Запрещает передавать `async`-функцию туда, где ожидается `void` (например, в синхронный обработчик).      |
| `typescript/no-unsafe-assignment`, `no-unsafe-call`, `no-unsafe-return`, `no-unsafe-member-access`, `no-unsafe-argument` | Полностью закрывает утечку `any` через внешние библиотеки и небезопасные приведения.                      |
| `typescript/switch-exhaustiveness-check` (`considerDefaultExhaustiveForUnions: false`)                                   | Каждый вариант union в `switch` должен быть обработан явно — наличие `default` не скрывает новый вариант. |
| `react/rules-of-hooks`, `react/exhaustive-deps`                                                                          | Базовые инварианты React.                                                                                 |
| `jsx-a11y` (плагин)                                                                                                      | Доступность разметки (роли, подписи, клавиатурная навигация).                                             |
| `import/no-duplicates`, `import/no-self-import`, `import/no-cycle`                                                       | Без дублей и циклических импортов.                                                                        |
| `oxc/no-accumulating-spread`                                                                                             | Ловит квадратичное копирование `[...acc, item]` внутри циклов и `reduce`.                                 |
| `sonarjs/no-duplicated-branches`                                                                                         | Запрещает идентичные ветки в `if`/`else`/`switch`.                                                        |
| `no-else-return`, `no-nested-ternary`, `eqeqeq`, `no-var`, `prefer-const`                                                | Плоский, предсказуемый поток управления без скрытых приведений типов.                                     |
| `no-warning-comments` (`todo`, `fixme`)                                                                                  | Запрещает копить `TODO`/`FIXME` в коде — либо решаем, либо заводим задачу.                                |

### Верхние пороги сложности (`apps/web/src/**/*.{ts,tsx}`)

| Правило                              | Порог | Пояснение                                                               |
| ------------------------------------ | ----- | ----------------------------------------------------------------------- |
| `max-depth`                          | `4`   | Не более 4 уровней вложенных управляющих блоков.                        |
| `sonarjs/cognitive-complexity`       | `15`  | Когнитивная сложность функции по SonarJS S3776.                         |
| `complexity` (`variant: "modified"`) | `20`  | Цикломатическая сложность (весь `switch` считается как одно ветвление). |

### Кастомные правила читаемости и UI (`atlas/*`)

| Правило                       | Реализация                                                               | Что проверяет                                                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `atlas/readable-conditions`   | [`readable-conditions.mjs`](../scripts/lint/readable-conditions.mjs)     | Запрещает 3+ условий в `if` или JSX-выражении (вынеси в именованный `const`), тернарники внутри JSX-разметки и вложенные тернарники. Не зависит от переносов строк после форматирования. |
| `atlas/sibling-keys`          | [`sibling-keys.mjs`](../scripts/lint/sibling-keys.mjs)                   | Ловит одинаковый `key` у прямых соседних JSX-элементов (например, два фильтра с `key={board.id}`).                                                                                       |
| `atlas/type-declarations`     | [`type-declarations.mjs`](../scripts/lint/type-declarations.mjs)         | PascalCase для `interface`/`type`/`enum`; в интерфейсах и строковых `enum` сначала обязательные поля, затем опциональные, внутри группы — алфавитно-числовой порядок.                    |
| `atlas/separate-declarations` | [`separate-declarations.mjs`](../scripts/lint/separate-declarations.mjs) | В `*.tsx`/`*.jsx` и `*.model.ts` запрещает inline `type`/`interface`/`enum` (выноси в `*.types.ts`) и верхнеуровневые статические константы данных (выноси в `*.constants.ts`).          |

**Пример `atlas/readable-conditions` и `atlas/sibling-keys`:**

```tsx
// ПЛОХО: тернарник в JSX, 3 условия в if, одинаковый key у соседей
if (!assigned || !active || archived) return null;
return (
  <>
    <FilterA key={board.id} />
    <FilterB key={board.id} />
    {isLoading ? <Spinner /> : <Content />}
  </>
);

// ХОРОШО: именованный предикат, ранний возврат, уникальные ключи с назначением
const isUnavailable = !assigned || !active || archived;
if (isUnavailable) return null;
if (isLoading) return <Spinner />;

return (
  <>
    <FilterA key={`filter-a:${board.id}`} />
    <FilterB key={`filter-b:${board.id}`} />
    <Content />
  </>
);
```

---

## 2. Архитектурные границы фронтенда (адаптируйте пути под свой проект)

| Правило                     | Реализация                                                                                                                          | Инвариант                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `atlas/web-layers`          | [`web-layers.mjs`](../scripts/lint/web-layers.mjs)                                                                                  | TSX/JSX-компоненты и хелперы `components/` не импортируют `src/api/*`, `axios`, `ky`, `undici`, `node-fetch`, `superagent` и не вызывают глобальные `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`. Слой `src/api/` не импортирует `pages/`, `components/`, `app/`. Прямой `fetch` в `pages/` запрещён — запросы живут в `src/api/` и вызываются из моделей. |
| `atlas/api-boundary`        | [`project.mjs`](../scripts/lint/project.mjs)                                                                                        | Фронтенд не импортирует runtime-код бэкенда (`apps/api`, `@atlasfactory/api`), а из `@atlasfactory/api-contracts` допускает **только** `import type` / `export type`.                                                                                                                                                                                               |
| `atlas/domain-boundary`     | [`domain-boundary.mjs`](../scripts/lint/domain-boundary.mjs)                                                                        | `apps/web/src/domain/*` импортирует только свой домен, чистые пакеты и `import type` контрактов. Запрещены `fetch`, `window`, `document`, `navigator`, `localStorage`, `sessionStorage`, `indexedDB`, `process`, React и Reatom.                                                                                                                                    |
| `atlas/public-entrypoints`  | [`public-entrypoints.mjs`](../scripts/lint/public-entrypoints.mjs) + [`feature-entries.json`](../scripts/lint/feature-entries.json) | Извне фичи (`pages/*`, `feedback`, `workspace-team`) разрешены импорты **только** её объявленных публичных модулей. Внутри фичи импорты свободны. Работает для `import`, `import type`, `export ... from`, `require` и `import()`.                                                                                                                                  |
| `atlas/declared-dependency` | [`dependencies.mjs`](../scripts/lint/dependencies.mjs)                                                                              | Любой импортируемый пакет должен быть объявлен в `package.json` этого workspace (`dependencies` для production-кода, `devDependencies` допустимы для тестов и `import type`).                                                                                                                                                                                       |

---

## 3. Правила Reatom v1001 (берите, если используете Reatom)

В AtlasFactory единственный владелец состояния на фронтенде — **Reatom v1001**. React отвечает только за рендер.

| Правило                                              | Реализация                                                                 | Что гарантирует                                                                                                                                                                                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@reatom/unit-naming-rule`                           | [`reatom.mjs`](../scripts/lint/reatom.mjs)                                 | Каждый `atom`, `action`, `computed`, `effect`, `reatom*` обязан иметь явное имя вторым аргументом.                                                                                                                                                  |
| `@reatom/async-rule`                                 | [`reatom-async.mjs`](../scripts/lint/reatom-async.mjs)                     | Каждый `await` внутри `action`/`computed`/`effect`/хуков Reatom обязан быть обёрнут в `wrap(...)` из `@reatom/core` (и запрещает устаревший `ctx.schedule`).                                                                                        |
| `@reatom/action-data-reset`                          | [`reatom-reset.mjs`](../scripts/lint/reatom-reset.mjs)                     | У `action.extend(withAsyncData())` запрещает вызывать `.reset()` на самом action — нужно `.data.reset()` (или `.abort()` для отмены).                                                                                                               |
| `@reatom/field-edit-now`                             | [`reatom-field-edit.mjs`](../scripts/lint/reatom-field-edit.mjs)           | Запрещает передавать `wrap(...)` в `onChange` контролируемых текстовых полей (`input`, `textarea`, `ScrollTextarea`, `PickerSearchField`), иначе курсор прыгает в конец; требуется синхронный `editNow`.                                            |
| `@reatom/react-hooks`                                | [`reatom-react-hooks.mjs`](../scripts/lint/reatom-react-hooks.mjs)         | Запрещает хуки из `@reatom/react` (`useAtom`, `useWrap`, ...) и namespace-импорт — подписка делается через `reatomComponent` / `reatomFactoryComponent`.                                                                                            |
| `atlas/reatom-tracked-read`                          | [`reatom-tracked-read.mjs`](../scripts/lint/reatom-tracked-read.mjs)       | Проверяет, что компоненты, читающие отслеживаемые Reatom-модели/хелперы во время рендера, обёрнуты в `reatomComponent` или `reatomFactoryComponent`.                                                                                                |
| `atlas/no-query-mutation-adapter`                    | [`query-mutation-adapter.mjs`](../scripts/lint/query-mutation-adapter.mjs) | Запрещает эмулировать React Query мутации `{ mutate, mutateAsync }` вместо именованных команд Reatom.                                                                                                                                               |
| `no-restricted-imports` & `no-restricted-properties` | [`.oxlintrc.json`](../.oxlintrc.json)                                      | Запрещает `useState`, `useReducer`, `useEffect`, `useLayoutEffect`, `useInsertionEffect` из `react` (и через `React.useState`), а также `nanostores`, `@nanostores/*`, `@tanstack/react-query`, `@tanstack/react-form` (оставляя Router и Virtual). |

> **Если в вашем проекте нет Reatom** (например, вы используете обычный React + TanStack Query / Zustand): просто удалите блок `jsPlugins` для `@reatom`, правило `atlas/reatom-tracked-read` и последний `override` в [`.oxlintrc.json`](../.oxlintrc.json) — все остальные правила продолжат работать из коробки.

---

## 4. CSS / Tailwind v4 (Stylelint)

Конфиг: [`stylelint.config.mjs`](../stylelint.config.mjs).

- Базируется на `stylelint-config-recommended`.
- Разрешает at-правила Tailwind v4: `@apply`, `@custom-variant`, `@theme`, `@utility`, `@source`, `@variant`.
- **Запрещает `transition: all` и `transition-property: all`** (`declaration-property-value-disallowed-list`), требуя указывать конкретные свойства (`transform`, `opacity`, `color` и т. д.), но разрешает `transition: none` и CSS-переменные вроде `var(--all)`.
- Отключены шумные правила для современного CSS nesting (`nesting-selector-no-missing-scoping-root`, `no-invalid-position-declaration`, `no-descending-specificity`).

---

## 5. Astro

Конфиг: [`scripts/lint/astro.config.mjs`](../scripts/lint/astro.config.mjs).

Oxlint не парсит `.astro`-шаблоны напрямую, поэтому для `**/*.astro` подключён лёгкий ESLint с `astro-eslint-parser` + `@typescript-eslint/parser`, который переиспользует те же правила `atlas/readable-conditions` и `no-nested-ternary` из `.oxlintrc.json`.

---

## 6. Форматирование и сортировка импортов (Oxfmt)

Конфиг: [`.oxfmtrc.json`](../.oxfmtrc.json).

- `singleQuote: true`, `printWidth: 100`, `sortPackageJson: false`.
- Автоматическая сортировка импортов без пустых строк между группами:
  1. `builtin` + `external`
  2. `internal` (`@/`, `@atlasfactory/`)
  3. `parent` + `sibling` + `index`
  4. `style`
  5. `unknown`

---

## 7. Эталонный TypeScript-конфиг и внешние сканеры

- Эталонный `tsconfig.json` фронтенда: [`frontend/tsconfig.reference.json`](./tsconfig.reference.json) (`strict: true`, `moduleResolution: "Bundler"`, `jsx: "react-jsx"`, `noEmit: true`, alias `@/*`).
- Периодический аудит (не блокирует каждый коммит, запускается через `npm run quality:report`):
  - **React Doctor** (`scripts/quality/scanners.mjs`) — проверяет React-антипаттерны (например, `no-array-index-as-key`).
  - **Knip** (`knip.config.mjs`) — неиспользуемые файлы, экспорты, CSS `@import` и зависимости.
  - **jscpd** (`.jscpd.json`) — дубликаты в компонентах (`tsx,jsx`), логике (`ts,js`) и стилях (`css`).

---

## Чеклист адаптации под ваш фронтенд-проект

1. Скопируйте [`.oxlintrc.json`](../.oxlintrc.json), [`.oxfmtrc.json`](../.oxfmtrc.json), [`stylelint.config.mjs`](../stylelint.config.mjs) и `scripts/lint/`.
2. В `.oxfmtrc.json` обновите `sortImports.internalPattern` на ваши алиасы (`["@/", "@your-org/"]`).
3. В `scripts/lint/module-paths.mjs` замените путь алиаса `@/` (`apps/web`) на ваш корень фронтенда (например, `src`).
4. В `scripts/lint/web-layers.mjs` и `scripts/lint/domain-boundary.mjs` замените `apps/web/src/` на ваш путь (например, `src/`).
5. Если используете `atlas/public-entrypoints` — очистите `scripts/lint/feature-entries.json` и внесите свои фичи.
6. Если не используете Reatom или Astro — удалите соответствующие блоки в `.oxlintrc.json` и `package.json`.
