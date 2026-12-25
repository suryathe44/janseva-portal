export interface AppConfig {
  port: number;
  host: string;
  corsOrigin: string;
  jwtSecret: string;
  hmacSecret: string;
  piiEncryptionKey: string;
  databaseUrl: string;
  redisUrl: string;
  s3Endpoint: string;
  s3Bucket: string;
  aiAssistantEnabled: boolean;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  otpTtlSeconds: number;
  otpResendCooldownSeconds: number;
  isProd: boolean;
}

const DEV_JWT_DEFAULT = 'dev-only-change-in-prod-32-bytes-minimum!!';
const DEV_HMAC_DEFAULT = 'dev-only-hmac-key-for-blind-indexes-32b';
const DEV_PII_DEFAULT = 'dev-only-aes256-key-32-bytes-exactly!';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProd = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET ?? DEV_JWT_DEFAULT;
  const hmacSecret = env.HMAC_SECRET ?? DEV_HMAC_DEFAULT;
  const piiEncryptionKey = env.PII_ENCRYPTION_KEY ?? DEV_PII_DEFAULT;
  const databaseUrl = env.DATABASE_URL ?? 'postgres://janseva:janseva_dev_pass@localhost:5432/janseva_db';

  if (isProd) {
    if (!env.JWT_SECRET || jwtSecret === DEV_JWT_DEFAULT || jwtSecret.length < 32) {
      throw new Error('FATAL: JWT_SECRET must be set (>= 32 chars) in production.');
    }
    if (!env.HMAC_SECRET || hmacSecret === DEV_HMAC_DEFAULT || hmacSecret.length < 32) {
      throw new Error('FATAL: HMAC_SECRET must be set (>= 32 chars) in production.');
    }
    if (!env.PII_ENCRYPTION_KEY || piiEncryptionKey === DEV_PII_DEFAULT || piiEncryptionKey.length < 32) {
      throw new Error('FATAL: PII_ENCRYPTION_KEY must be set (>= 32 chars) in production.');
    }
    if (!env.DATABASE_URL) {
      throw new Error('FATAL: DATABASE_URL must be set in production.');
    }
  }

  return {
    port: Number(env.PORT ?? 4000),
    host: env.HOST ?? '0.0.0.0',
    corsOrigin: env.CORS_ORIGIN ?? 'http://localhost:3000',
    jwtSecret,
    hmacSecret,
    piiEncryptionKey,
    databaseUrl,
    redisUrl: env.REDIS_URL ?? 'redis://localhost:6379',
    s3Endpoint: env.S3_ENDPOINT ?? 'http://localhost:9000',
    s3Bucket: env.S3_BUCKET ?? 'janseva-private-docs',
    aiAssistantEnabled: env.AI_ASSISTANT_ENABLED === 'true',
    accessTokenTtlSeconds: 15 * 60,
    refreshTokenTtlSeconds: 7 * 24 * 60 * 60,
    otpTtlSeconds: 5 * 60,
    otpResendCooldownSeconds: 30,
    isProd,
  };
}

export const config = loadConfig();
