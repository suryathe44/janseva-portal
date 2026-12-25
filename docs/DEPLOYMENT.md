# Deployment & Load-Testing Guide

## 1. Local Infrastructure (Docker Compose)
```bash
cp .env.example .env
docker compose up -d
cd backend && npm install && npm run migrate
```

## 2. Production Environment Requirements
When `NODE_ENV=production`, `backend/src/config.ts` enforces fail-fast startup validation:
- `JWT_SECRET` (>= 32 random chars)
- `HMAC_SECRET` (>= 32 random chars)
- `PII_ENCRYPTION_KEY` (>= 32 random chars)
- `DATABASE_URL` (PostgreSQL connection string)

## 3. Container Builds
- Backend image: `docker build -t janseva-backend ./backend`
- Frontend image: `docker build -t janseva-frontend ./frontend`

## 4. Load Testing & Capacity Assumptions
- Script: [k6-citizen-flow.js](../load-tests/k6-citizen-flow.js) (`k6 run load-tests/k6-citizen-flow.js`).
- A single stateless Fastify node + PostgreSQL + Redis is sized for hundreds of concurrent requests/sec; scaling to state-wide crore-scale traffic requires horizontal Kubernetes replicas, PgBouncer connection pooling, Redis Cluster, CDN caching for static assets, and BullMQ background workers.
