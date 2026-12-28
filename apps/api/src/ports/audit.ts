import type { AuditEvent, AuditEventInput, AuditObject } from '../domain/audit.js';

export type AuditFilter = {
  workspaceId: string;
  projectIds?: string[];
  objectType?: AuditObject;
  objectId?: string;
  /** Limit to events of these companies; undefined means every company (admin). */
  companyIds?: string[];
  /** Limit to actions whose first segment (before the dot) is one of these, e.g. `time`, `rate`. */
  actionPrefixes?: string[];
  before?: string;
  limit: number;
};

export interface AuditReader {
  list(filter: AuditFilter): Promise<AuditEvent[]>;
}

export interface AuditLog extends AuditReader {
  record(event: AuditEventInput): Promise<void>;
}
