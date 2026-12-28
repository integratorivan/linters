# Backend: линтеры, архитектурные границы и миграции

Этот раздел собирает всё, что охраняет качество бэкенда в AtlasFactory: type-aware Oxlint, пороги сложности, чистый домен, направление зависимостей между HTTP/портами/БД, запрет ручных транзакций PostgreSQL, аудит внутри команд, типобезопасные HTTP-контракты Fastify, курсорную пагинацию, неизменность SQL-миграций и мутационное тестирование.

> Все правила взяты из [`.oxlintrc.json`](../.oxlintrc.json) и [`scripts/lint/`](../scripts/lint/) «как есть». Подробные решения и мотивация также зафиксированы в [`practices/backend-boundaries.md`](../practices/backend-boundaries.md) и [`practices/architecture-and-complexity.md`](../practices/architecture-and-complexity.md).

---

## 1. Универсальные правила (подходят для любого TypeScript / Node.js бэкенда)

### Type-aware TypeScript и сложность (`apps/api/src/**/*.ts`)

| Правило                                                                                | Порог / режим                                                          | Что ловит                                                                                                           |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `typescript/no-floating-promises`                                                      | `error`                                                                | Потерянные промисы (необработанные отказы БД/HTTP/очередей).                                                        |
| `typescript/no-misused-promises`                                                       | `error`                                                                | Промис в условии `if (asyncFn())` или синхронном callback.                                                          |
| `typescript/no-unsafe-*` (`assignment`, `call`, `return`, `member-access`, `argument`) | `error`                                                                | Утечки `any` в бизнес-логике и работе с ответами БД/HTTP.                                                           |
| `typescript/switch-exhaustiveness-check`                                               | `considerDefaultExhaustiveForUnions: false`                            | Необработанные ветки union-типов даже при наличии `default`.                                                        |
| `atlas/no-await-assertion`                                                             | [`backend-transactions.mjs`](../scripts/lint/backend-transactions.mjs) | Запрещает `(await repo.findById(id))!` — отсутствие записи нужно обработать явно.                                   |
| `atlas/readable-conditions`                                                            | [`readable-conditions.mjs`](../scripts/lint/readable-conditions.mjs)   | Запрещает >= 3 условий в `if` (выноси в именованную переменную) и вложенные тернарники.                             |
| `atlas/type-declarations`                                                              | [`type-declarations.mjs`](../scripts/lint/type-declarations.mjs)       | PascalCase + сортировка полей интерфейсов и строковых enum.                                                         |
| `atlas/declared-dependency`                                                            | [`dependencies.mjs`](../scripts/lint/dependencies.mjs)                 | Запрещает импортировать транзитивные/корневые пакеты, не объявленные в `dependencies` бэкенда.                      |
| `atlas/meaningful-test`                                                                | [`meaningful-test.mjs`](../scripts/lint/meaningful-test.mjs)           | Запрещает пустые тесты `test('...', () => {})` и всегда истинные проверки `assert.equal(x, x)` / `assert.ok(true)`. |
| `max-depth`                                                                            | `4`                                                                    | Не более 4 вложенных управляющих блоков.                                                                            |
| `sonarjs/cognitive-complexity`                                                         | `15`                                                                   | Когнитивная сложность функции.                                                                                      |
| `complexity` (`modified`)                                                              | `20`                                                                   | Цикломатическая сложность функции.                                                                                  |
| `oxc/no-accumulating-spread`                                                           | `error`                                                                | Ловит O(n^2) копирование массивов/объектов через spread в циклах.                                                   |
| `sonarjs/no-duplicated-branches`                                                       | `error`                                                                | Одинаковые ветки в `if`/`else`/`switch`.                                                                            |

> Для `**/*.test.ts` в `.oxlintrc.json` точечно ослаблены только `typescript/no-floating-promises` и `typescript/no-unsafe-member-access`, чтобы не мешать `node:test` и проверкам JSON-ответов.

---

## 2. Архитектурные границы бэкенда (`atlas/*`)

### Чистый домен (`atlas/domain-boundary`)

Реализация: [`scripts/lint/domain-boundary.mjs`](../scripts/lint/domain-boundary.mjs).

`apps/api/src/domain/**` может импортировать **только**:

- модули внутри самого `apps/api/src/domain/`;
- чистые пакеты без I/O (`@atlasfactory/time-format`);
- `import type` из `@atlasfactory/api-contracts`;
- `node:test` и `node:assert` (только в `*.test.*`).

Запрещены: `fastify`, `pg`, `node:fs`, `fetch`, `process` и любые фреймворковые типы (`import type { FastifyInstance } from 'fastify'` тоже запрещён).

### Направление слоёв API (`atlas/api-layers`)

Реализация: [`scripts/lint/api-layers.mjs`](../scripts/lint/api-layers.mjs).

- HTTP-маршруты (`*routes.ts`) не импортируют runtime PostgreSQL (`pg`), `db/*`, `*store*`, `*repo*`. Разрешены только `import type` контрактов; реальные зависимости собираются в composition root.
- Порты (`ports/*`, `*-port.ts`) не зависят от конкретных реализаций (`pg`, `db/*`, `*store*`, `*repo*`) даже через `import type`.

```ts
// ПЛОХО (в work-analytics/routes.ts)
import { createAnalyticsStore } from './store.js';

// ХОРОШО (в work-analytics/routes.ts)
import type { AnalyticsPort } from './port.js';
export function registerRoutes(app: FastifyInstance, analytics: AnalyticsPort) { ... }
```

---

## 3. PostgreSQL, аудит, Fastify-контракты и курсоры (стек-специфичные правила)

| Правило                       | Реализация                                                                                                                        | Что гарантирует                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `atlas/no-manual-transaction` | [`backend-transactions.mjs`](../scripts/lint/backend-transactions.mjs) + [`pg-references.mjs`](../scripts/lint/pg-references.mjs) | Запрещает `pool.connect()` и ручной SQL `BEGIN`/`COMMIT`/`ROLLBACK`/`START TRANSACTION`/`SET TRANSACTION`/`SAVEPOINT`/`END`/`ABORT` вне `apps/api/src/db/` и `migrations/runner.ts`. Транзакции открываются только через `inTransaction` или `CommandContext`. Понимает алиасы и не срабатывает на MCP `server.connect(transport)`.                                                                                           |
| `atlas/audit-in-command`      | [`audit-in-command.mjs`](../scripts/lint/audit-in-command.mjs)                                                                    | В перенесённых `routes`/`operations` запрещает принимать независимый `AuditLog` параметром; запись `audit.record(...)` разрешена только через первый параметр `commandOperation` / `CommandContext.run`, связанный с транзакцией команды.                                                                                                                                                                                     |
| `atlas/http-success-contract` | [`http-success-contract.mjs`](../scripts/lint/http-success-contract.mjs)                                                          | Для критичных маршрутов (`POST /api/login`, `POST /api/register`) требует явный контракт `LoginRoute`/`RegisterRoute`, типизированный `FastifyReply<Route>` и возврат через `reply.code(status).send(body)` (а не голый `return`), чтобы TypeScript отвергал `null`, неверный статус или неверную форму ответа. Проверяется компилятором в [`scripts/http-contracts-lint.test.mjs`](../scripts/http-contracts-lint.test.mjs). |
| `atlas/cursor-entrypoints`    | [`cursor-entrypoints.mjs`](../scripts/lint/cursor-entrypoints.mjs)                                                                | Гарантирует, что курсорные хранилища (`audit/store.ts`, `notifications/store.ts`) реально вызывают `encodePageCursor`, `decodePageCursor` и `pageCursorPredicate` (одного импорта недостаточно).                                                                                                                                                                                                                              |

---

## 4. Неизменность SQL-миграций

Скрипты: [`scripts/check-migrations.mjs`](../scripts/check-migrations.mjs), [`scripts/migration-history.mjs`](../scripts/migration-history.mjs), [`apps/api/src/migrations/files.ts`](../apps/api/src/migrations/files.ts).
Тесты: [`scripts/migration-history.test.mjs`](../scripts/migration-history.test.mjs) и [`scripts/quality-gates.test.mjs`](../scripts/quality-gates.test.mjs).

Что проверяется:

1. **Неизменность прошлого**: сравнивает Git-дерево с базовым коммитом (`--no-renames --diff-filter=MDT`) — любое изменение, удаление, смена типа или переименование уже существующего `.sql`-файла блокирует проверку.
2. **Строгое именование и непрерывность**: все файлы должны называться `NNNN_snake_case.sql`, начинаться с `0001` и не иметь пропусков (`0001`, `0002`, `0003`…).
3. **Умная работа с feature-ветками в `pre-push`**: пока вы работаете в своей ветке, новую миграцию (которой ещё нет в `develop`) можно дорабатывать и перепушивать; но попытка изменить миграцию, уже попавшую в `develop`, мгновенно блокируется.

Единый выбор базы ([`scripts/check-base.mjs`](../scripts/check-base.mjs)):

1. Явный аргумент CLI (`npm run check:migrations -- <base-sha>`)
2. `CI_MERGE_REQUEST_DIFF_BASE_SHA`
3. Ненулевой `CI_COMMIT_BEFORE_SHA`
4. `HEAD^` в CI или `HEAD` локально

---

## 5. Эталонный TypeScript-конфиг и мутационное тестирование

- Эталонный `tsconfig.json` бэкенда: [`backend/tsconfig.reference.json`](./tsconfig.reference.json) (`strict: true`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `target: "ES2022"`).
- **Stryker** ([`stryker.config.json`](../stryker.config.json), [`scripts/quality/stryker.config.json`](../scripts/quality/stryker.config.json)) — точечное мутационное тестирование самых критичных чистых модулей (правила биллинга/таймеров, приоритеты), запускаемое через `npm run quality:report -- mutation --out <dir>`.

---

## Чеклист адаптации под ваш бэкенд-проект

1. Скопируйте [`.oxlintrc.json`](../.oxlintrc.json), [`.oxfmtrc.json`](../.oxfmtrc.json) и `scripts/lint/`.
2. Замените в `.oxlintrc.json` и правилах `apps/api/src/` на ваш путь исходников бэкенда (например, `src/` или `services/api/src/`).
3. Подключите `atlas/domain-boundary`, `atlas/api-layers`, `atlas/no-await-assertion`, `atlas/readable-conditions`, `atlas/declared-dependency` и `atlas/meaningful-test` — они полезны на любом Node/TS бэкенде.
4. Если используете SQL-миграции файлами — перенесите `scripts/migration-history.mjs`, `scripts/check-migrations.mjs`, `apps/api/src/migrations/files.ts` и поправьте переменную `directory` в `migration-history.mjs` на вашу папку миграций.
5. Правила `no-manual-transaction`, `audit-in-command`, `http-success-contract` и `cursor-entrypoints` используйте как готовые AST-шаблоны под ваши конкретные обёртки БД, аудита и HTTP-фреймворка.
