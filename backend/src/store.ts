import crypto from 'node:crypto';
import { config } from './config.js';
import { PlatformRole, sha256Hex } from './crypto.js';

export interface UserRecord {
  id: string;
  loginId: string;
  mobileHmac: string;
  mobileEncrypted: string;
  mobileMasked: string;
  fullName: string;
  passwordHash: string;
  role: PlatformRole;
  departmentCode: string | null;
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

export type ApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'DOCUMENTS_REQUIRED'
  | 'APPROVED'
  | 'REJECTED';

export interface ApplicationRecord {
  id: string;
  trackingNumber: string | null;
  userId: string;
  serviceCode: string;
  status: ApplicationStatus;
  currentStep: number;
  formData: Record<string, unknown>;
  draftVersion: number;
  idempotencyKey: string | null;
  submittedAt: string | null;
  updatedAt: string;
}

export interface ApplicationEventRecord {
  id: number;
  applicationId: string;
  fromStatus: ApplicationStatus | null;
  toStatus: ApplicationStatus;
  actorId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface ServiceDefinitionRecord {
  code: string;
  departmentCode: string;
  nameEn: string;
  nameHi: string;
  slaDays: number;
  feeInr: number;
  version: number;
  eligibilityRules: Record<string, unknown>;
  requiredDocs: string[];
  isActive: boolean;
}

export interface GrievanceRecord {
  id: string;
  trackingNumber: string;
  userId: string;
  departmentCode: string;
  category: string;
  subject: string;
  description: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  resolutionNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DocumentScanStatus = 'PENDING' | 'SCANNING' | 'CLEAN' | 'INFECTED';

export interface DocumentMetadataRecord {
  id: string;
  applicationId: string;
  uploadedBy: string;
  docType: string;
  objectKey: string;
  originalFilename: string;
  declaredMimeType: string;
  detectedMagicMime: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  scanStatus: DocumentScanStatus;
  version: number;
  createdAt: string;
}

export interface DocumentAccessLogRecord {
  id: number;
  documentId: string;
  actorId: string;
  action: 'UPLOAD' | 'SIGNED_URL_ISSUED' | 'DOWNLOADED' | 'QUARANTINED';
  ipAddress: string;
  createdAt: string;
}

export interface AiInteractionMetadataRecord {
  id: string;
  userId: string | null;
  serviceCode: string | null;
  queryCategory: string;
  citedDocIds: string[];
  escalatedToHuman: boolean;
  createdAt: string;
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
  appEvents: ApplicationEventRecord[] = [];
  servicesByCode = new Map<string, ServiceDefinitionRecord>();
  grievancesById = new Map<string, GrievanceRecord>();
  docsById = new Map<string, DocumentMetadataRecord>();
  docBlobsByKey = new Map<string, Buffer>();
  docAccessLogs: DocumentAccessLogRecord[] = [];
  aiAssistantEnabled = config.aiAssistantEnabled;
  aiInteractionLogs: AiInteractionMetadataRecord[] = [];
  idempotencyCache = new Map<string, IdempotencyEntry>();
  auditLogs: AuditLogEntry[] = [];

  recordAppEvent(
    applicationId: string,
    fromStatus: ApplicationStatus | null,
    toStatus: ApplicationStatus,
    actorId: string | null,
    reason: string | null = null
  ): ApplicationEventRecord {
    const evt: ApplicationEventRecord = {
      id: this.appEvents.length + 1,
      applicationId,
      fromStatus,
      toStatus,
      actorId,
      reason,
      createdAt: new Date().toISOString(),
    };
    this.appEvents.push(evt);
    return evt;
  }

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
      BIRTH_CERT: 'BRT',
      PENSION_OLD_AGE: 'PEN',
      GRIEVANCE: 'GRV',
    };
    const prefix = prefixMap[serviceCode] ?? 'GS';
    return `UP-${prefix}-${year}-${seq}`;
  }

  newId(): string {
    return crypto.randomUUID();
  }
}

export const store = new PortalStore();

// Seed configurable services (v1)
const defaultServices: ServiceDefinitionRecord[] = [
  {
    code: 'RATION_CARD_NEW',
    departmentCode: 'FCS',
    nameEn: 'New Ration Card (NFSA)',
    nameHi: 'नया राशन कार्ड (NFSA)',
    slaDays: 30,
    feeInr: 0,
    version: 1,
    eligibilityRules: { ruralIncomeCapInr: 200000, urbanIncomeCapInr: 300000 },
    requiredDocs: ['HEAD_PHOTO_30KB', 'BANK_PASSBOOK_300KB', 'AADHAAR_MEMBERS'],
    isActive: true,
  },
  {
    code: 'INCOME_CERT',
    departmentCode: 'REV',
    nameEn: 'Income Certificate',
    nameHi: 'आय प्रमाण पत्र',
    slaDays: 20,
    feeInr: 15,
    version: 1,
    eligibilityRules: {},
    requiredDocs: ['IDENTITY_PROOF', 'ADDRESS_PROOF', 'SELF_DECLARATION'],
    isActive: true,
  },
  {
    code: 'CASTE_CERT',
    departmentCode: 'REV',
    nameEn: 'Caste Certificate',
    nameHi: 'जाति प्रमाण पत्र',
    slaDays: 20,
    feeInr: 15,
    version: 1,
    eligibilityRules: {},
    requiredDocs: ['IDENTITY_PROOF', 'ADDRESS_PROOF', 'SELF_DECLARATION'],
    isActive: true,
  },
  {
    code: 'DOMICILE_CERT',
    departmentCode: 'REV',
    nameEn: 'Domicile Certificate',
    nameHi: 'निवास प्रमाण पत्र',
    slaDays: 20,
    feeInr: 15,
    version: 1,
    eligibilityRules: { minYearsInState: 3 },
    requiredDocs: ['IDENTITY_PROOF', 'ADDRESS_PROOF', 'SELF_DECLARATION'],
    isActive: true,
  },
  {
    code: 'BIRTH_CERT',
    departmentCode: 'PANCH',
    nameEn: 'Birth Certificate Registration',
    nameHi: 'जन्म प्रमाण पत्र पंजीकरण',
    slaDays: 15,
    feeInr: 0,
    version: 1,
    eligibilityRules: {},
    requiredDocs: ['HOSPITAL_SLIP', 'PARENTS_ID'],
    isActive: true,
  },
  {
    code: 'PENSION_OLD_AGE',
    departmentCode: 'SW',
    nameEn: 'Old Age Pension Application',
    nameHi: 'वृद्धावस्था पेंशन आवेदन',
    slaDays: 30,
    feeInr: 0,
    version: 1,
    eligibilityRules: { minAgeYears: 60 },
    requiredDocs: ['AGE_PROOF', 'INCOME_CERT', 'BANK_PASSBOOK'],
    isActive: true,
  },
];
for (const svc of defaultServices) {
  store.servicesByCode.set(svc.code, svc);
}

// Seed a sample verified certificate so citizens/testers can immediately try Track & Verify
const sampleId = '00000000-0000-4000-8000-000000000001';
store.appsById.set(sampleId, {
  id: sampleId,
  trackingNumber: 'UP-INC-2026-00000001',
  userId: 'demo-seed',
  serviceCode: 'INCOME_CERT',
  status: 'APPROVED',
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
store.recordAppEvent(sampleId, null, 'DRAFT', 'demo-seed');
store.recordAppEvent(sampleId, 'DRAFT', 'SUBMITTED', 'demo-seed');
store.recordAppEvent(sampleId, 'SUBMITTED', 'APPROVED', 'demo-officer', 'Verified by Tehsildar');
