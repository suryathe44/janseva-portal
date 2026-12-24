import crypto from 'node:crypto';
import { sha256Hex } from './crypto.js';

export interface UserRecord {
  id: string;
  loginId: string;
  mobileHmac: string;
  mobileMasked: string;
  fullName: string;
  passwordHash: string;
  role: 'citizen' | 'verifier' | 'inspector' | 'admin';
  status: 'pending_verification' | 'active' | 'locked';
  preferredLang: 'hi' | 'en';
  failedLoginCount: number;
  lockedUntil: number | null;
  createdAt: string;
}

export interface RefreshSessionRecord {
  id: string;
  userId: string;
  tokenFamilyId: string;
  refreshTokenHash: string;
  isRevoked: boolean;
  expiresAt: number;
  createdAt: string;
}

export interface OtpRecord {
  codeHash: string;
  purpose: 'register' | 'login' | 'recover';
  expiresAt: number;
  resendAvailableAt: number;
  attempts: number;
}

export interface ApplicationRecord {
  id: string;
  trackingNumber: string | null;
  userId: string;
  serviceCode: string;
  status: 'draft' | 'queued' | 'submitted' | 'under_verification' | 'approved' | 'rejected';
  currentStep: number;
  formData: Record<string, unknown>;
  draftVersion: number;
  idempotencyKey: string | null;
  submittedAt: string | null;
  updatedAt: string;
}

export interface IdempotencyEntry {
  statusCode: number;
  body: unknown;
  expiresAt: number;
}

export interface AuditLogEntry {
  id: number;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: Record<string, unknown>;
  prevHash: string;
  rowHash: string;
  createdAt: string;
}

/**
 * In-memory store matching PostgreSQL + Redis semantics for zero-config MVP startup.
 * Swap with pg + ioredis adapters in production without changing route handlers.
 */
class PortalStore {
  usersById = new Map<string, UserRecord>();
  usersByLoginId = new Map<string, UserRecord>();
  usersByMobileHmac = new Map<string, UserRecord>();
  sessionsByHash = new Map<string, RefreshSessionRecord>();
  otpsByKey = new Map<string, OtpRecord>();
  appsById = new Map<string, ApplicationRecord>();
  draftsByUserAndService = new Map<string, ApplicationRecord>();
  idempotencyCache = new Map<string, IdempotencyEntry>();
  auditLogs: AuditLogEntry[] = [];

  appendAudit(
    actorId: string | null,
    action: string,
    resourceType: string,
    resourceId: string | null,
    metadata: Record<string, unknown> = {}
  ): AuditLogEntry {
    const prevHash =
      this.auditLogs.length > 0
        ? this.auditLogs[this.auditLogs.length - 1].rowHash
        : '0'.repeat(64);
    const createdAt = new Date().toISOString();
    const payload = `${prevHash}|${actorId ?? 'anon'}|${action}|${resourceType}|${resourceId ?? ''}|${createdAt}`;
    const rowHash = sha256Hex(payload);
    const entry: AuditLogEntry = {
      id: this.auditLogs.length + 1,
      actorId,
      action,
      resourceType,
      resourceId,
      metadata,
      prevHash,
      rowHash,
      createdAt,
    };
    this.auditLogs.push(entry);
    return entry;
  }

  revokeTokenFamily(tokenFamilyId: string): void {
    for (const session of this.sessionsByHash.values()) {
      if (session.tokenFamilyId === tokenFamilyId) {
        session.isRevoked = true;
      }
    }
  }

  nextTrackingNumber(serviceCode: string): string {
    const year = new Date().getFullYear();
    const seq = String(this.appsById.size + 1).padStart(8, '0');
    const prefix = serviceCode === 'RATION_CARD_NEW' ? 'RC' : 'GS';
    return `UP-${prefix}-${year}-${seq}`;
  }

  newId(): string {
    return crypto.randomUUID();
  }
}

export const store = new PortalStore();
