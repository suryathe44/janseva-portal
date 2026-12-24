export const config = {
  port: Number(process.env.PORT ?? 4000),
  host: process.env.HOST ?? '0.0.0.0',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-change-in-prod-32-bytes-minimum!!',
  hmacSecret: process.env.HMAC_SECRET ?? 'dev-only-hmac-key-for-blind-indexes-32b',
  accessTokenTtlSeconds: 15 * 60, // 15 minutes
  refreshTokenTtlSeconds: 7 * 24 * 60 * 60, // 7 days
  otpTtlSeconds: 5 * 60, // 5 minutes
  otpResendCooldownSeconds: 30,
  isProd: process.env.NODE_ENV === 'production',
};
