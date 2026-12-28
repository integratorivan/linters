import path from 'node:path';
import { checkBase } from './check-base.mjs';
import { assertMigrationHistory } from './migration-history.mjs';

assertMigrationHistory(path.resolve(import.meta.dirname, '..'), checkBase(process.argv[2]));
