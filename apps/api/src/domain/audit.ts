/**
 * Audit trail for money data (time entries, rates, budgets, invoices), reminders to fill in time
 * and the life of a task (created, updated, archived, restored, deleted).
 * Actions are short verbs; `meta` holds the before/after values that matter for that action.
 * The trail also keeps `timesheet.*` events from the removed weekly approval; they are read, never written.
 */
export type AuditAction =
  | 'time.category.updated'
  | 'time.category.deleted'
  | 'time.created'
  | 'time.updated'
  | 'time.deleted'
  | 'timer.stopped'
  | 'time.fill_reminded'
  | 'rate.user.changed'
  | 'rate.project.changed'
  | 'rate.member.changed'
  | 'capacity.changed'
  | 'role.user.changed'
  | 'role.created'
  | 'role.renamed'
  | 'role.permissions.changed'
  | 'role.deleted'
  | 'user.frozen'
  | 'user.unfrozen'
  | 'user.excluded'
  | 'budget.changed'
  | 'project.internal.changed'
  | 'project.deleted'
  | 'board.deleted'
  | 'telegram.binding.updated'
  | 'telegram.binding.removed'
  | 'telegram.bot.updated'
  | 'telegram.bot.removed'
  | 'estimate.changed'
  | 'task.created'
  | 'task.updated'
  | 'task.archived'
  | 'task.restored'
  | 'task.deleted'
  | 'task.comment_deleted'
  | 'invoice.created'
  | 'invoice.status'
  | 'invoice.deleted';

/** 'timesheet' only marks historical events of the removed weekly approval. */
export type AuditObject =
  | 'time_entry'
  | 'user'
  | 'role'
  | 'project'
  | 'task'
  | 'timesheet'
  | 'invoice';

export type AuditEventInput = {
  workspaceId: string;
  actorEmail: string;
  action: AuditAction;
  objectType: AuditObject;
  objectId: string | null;
  projectId?: string | null;
  companyId?: string | null;
  meta?: Record<string, unknown>;
  /** The access token the change was made with; null when it was made in the browser. */
  viaTokenId?: string | null;
};

/** `viaTokenName` names the token a change came through, kept after the token is deleted. */
export type AuditEvent = Required<AuditEventInput> & {
  id: string;
  at: string;
  actorName: string | null;
  viaTokenName: string | null;
  actorAvatarId?: string | null;
  cursor?: string;
};
