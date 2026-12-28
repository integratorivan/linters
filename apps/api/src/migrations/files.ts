import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

export type Migration = { version: number; name: string; sql: string; checksum: string };

const fileName = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export const migrationsDir = new URL('./sql/', import.meta.url);

/** Numbered SQL files in version order. Versions must start at 1 and have no gaps. */
export function readMigrations(dir: URL = migrationsDir, names = readdirSync(dir)): Migration[] {
  const files = names.filter((file) => file.endsWith('.sql'));
  const migrations = files.map((file) =>
    toMigration(file, readFileSync(new URL(file, dir), 'utf8')),
  );
  return checkSequence(migrations.sort((a, b) => a.version - b.version));
}

export function toMigration(file: string, sql: string): Migration {
  const match = fileName.exec(file);
  if (!match) throw new Error(`Migration file ${file} must be named NNNN_snake_case.sql`);

  const normalized = normalizeLineEndings(sql);
  return {
    version: Number(match[1]),
    name: match[2],
    sql: normalized,
    checksum: checksumOf(normalized),
  };
}

export function checkSequence(migrations: Migration[]) {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1)
      throw new Error(
        `Expected migration ${String(index + 1).padStart(4, '0')}, found ${label(migration)}`,
      );
  });

  return migrations;
}

export const normalizeLineEndings = (text: string) => text.replace(/\r\n/g, '\n');

export function matchesMigrationChecksum(migration: Migration, checksum: string) {
  if (migration.checksum === checksum) return true;
  // Older Windows runs recorded the hash of CRLF files before normalization.
  return checksumOf(migration.sql.replace(/\n/g, '\r\n')) === checksum;
}

export function checksumOf(sql: string) {
  return createHash('sha256').update(sql).digest('hex');
}

export function label(migration: Pick<Migration, 'version' | 'name'>) {
  return `${String(migration.version).padStart(4, '0')}_${migration.name}`;
}
