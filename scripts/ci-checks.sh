#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

check_static() {
  node scripts/ci-e2e.mjs check
  npm run check:migrations
  npm run contracts:check
  npm run lint
  npm run format:check
  npm run typecheck -- --filter='!@atlasfactory/api' --filter='!@atlasfactory/landing'
  npm run build -- --filter='!@atlasfactory/web'
}

check_unit() {
  npm test
  export AGE_BIN="${AGE_BIN:-$(command -v age || true)}"
  export AGE_KEYGEN_BIN="${AGE_KEYGEN_BIN:-$(command -v age-keygen || true)}"
  if [[ -z "$AGE_BIN" || -z "$AGE_KEYGEN_BIN" ]]; then
    echo 'Для тестов резервного копирования нужны age и age-keygen.' >&2
    return 1
  fi
  PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s deploy/backups -p 'test_*.py' -v
}

check_database() {
  : "${S1_DATABASE_URL:?S1_DATABASE_URL is required for database checks}"
  node --import tsx --test --test-name-pattern='PostgreSQL serves the signature' apps/api/src/attachment-video-routes.test.ts
  node scripts/ci-e2e.mjs database
}

check_browser() {
  npm run bundle -w @atlasfactory/web
  E2E_WEB_DIST=1 node scripts/ci-e2e.mjs browser
  node scripts/ci-e2e.mjs demo
}

case "${1:-}" in
  static) check_static ;;
  unit) check_unit ;;
  database) check_database ;;
  browser) check_browser ;;
  all)
    check_static
    check_unit
    check_database
    check_browser
    ;;
  *)
    echo 'Использование: bash scripts/ci-checks.sh {static|unit|database|browser|all}' >&2
    exit 2
    ;;
esac
