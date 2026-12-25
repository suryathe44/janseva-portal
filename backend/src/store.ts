import crypto from 'node:crypto';
import { sha256Hex } from './crypto.js';

export interface UserRecord {
  id: string;
  loginId: string;
  mobileHmac: string;
  mobileEncrypted: string;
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
  ipAddress: string;
  userAgent: string;
  isRevoked: boolean;
  expiresAt: number;
  createdAt: string;
  lastUsedAt: string;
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
    const prefixMap: Record<string, string> = {
      RATION_CARD_NEW: 'RC',
      INCOME_CERT: 'INC',
      CASTE_CERT: 'CST',
      DOMICILE_CERT: 'DOM',
    };
    const prefix = prefixMap[serviceCode] ?? 'GS';
    return `UP-${prefix}-${year}-${seq}`;
  }

  newId(): string {
    return crypto.randomUUID();
  }
}

export const store = new PortalStore();

// Seed a sample verified certificate so citizens/testers can immediately try Track & Verify
const sampleId = '00000000-0000-4000-8000-000000000001';
store.appsById.set(sampleId, {
  id: sampleId,
  trackingNumber: 'UP-INC-2026-00000001',
  userId: 'demo-seed',
  serviceCode: 'INCOME_CERT',
  status: 'approved',
  currentStep: 3,
  formData: {
    applicantName: 'Sunita Devi',
    district: 'Lucknow',
    tehsil: 'Mohanlalganj',
    annualIncome: '84000',
  },
  draftVersion: 1,
  idempotencyKey: null,
  submittedAt: '2026-12-10T10:15:00.000Z',
  updatedAt: '2026-12-18T14:30:00.000Z',
});
