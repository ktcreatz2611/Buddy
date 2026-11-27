import { db } from '@/lib/db';
import { auditEvents, toolCalls } from '@/lib/db/schema';
import { isValidUuid } from '@/lib/api/auth-guard';
import { redactSecrets } from '@/lib/memory/secret-denylist';

function sanitizeJsonForAudit(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSecrets(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(sanitizeJsonForAudit);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/key|secret|token|password|auth/i.test(k) && typeof v === 'string') {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeJsonForAudit(v);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Log an audit event cleanly without throwing on secondary logging failures.
 */
export async function logAuditEvent(event: {
  action: string;
  userId?: string;
  workspaceId?: string;
  resourceType?: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  try {
    await db
      .insert(auditEvents)
      .values({
        action: event.action,
        userId: isValidUuid(event.userId) ? event.userId : null,
        workspaceId: isValidUuid(event.workspaceId) ? event.workspaceId : null,
        entityType: event.resourceType ?? null,
        entityId: isValidUuid(event.resourceId) ? event.resourceId : null,
        details: event.metadata ? (sanitizeJsonForAudit(event.metadata) as Record<string, unknown>) : null,
        ipAddress: event.ipAddress ?? null,
      })
      .execute();
  } catch (err) {
    console.error('[AuditLogger] Failed to write audit event:', err);
  }
}

/**
 * Log a tool call execution safely (validates UUID FKs and redacts secrets).
 */
export async function logToolCall(call: {
  toolName: string;
  sessionId?: string;
  messageId?: string;
  input: unknown;
  output: unknown;
  durationMs: number;
  success: boolean;
}): Promise<void> {
  try {
    await db
      .insert(toolCalls)
      .values({
        toolName: call.toolName,
        sessionId: isValidUuid(call.sessionId) ? call.sessionId : null,
        messageId: isValidUuid(call.messageId) ? call.messageId : null,
        input: sanitizeJsonForAudit(call.input),
        output: sanitizeJsonForAudit(call.output),
        durationMs: Math.max(0, Math.round(call.durationMs)),
        success: call.success,
      })
      .execute();
  } catch (err) {
    console.error('[AuditLogger] Failed to write tool call:', err);
  }
}
