import http from 'k6/http';
import { check, sleep } from 'k6';

// Load-test scenario for JanSeva Portal API
// Run: k6 run load-tests/k6-citizen-flow.js
export const options = {
  stages: [
    { duration: '30s', target: 50 },  // ramp-up to 50 concurrent citizens
    { duration: '1m', target: 100 },  // steady state 100 VUs
    { duration: '20s', target: 0 },   // ramp-down
  ],
  thresholds: {
    http_req_duration: ['p(95)<400'], // 95% of requests under 400ms
    http_req_failed: ['rate<0.01'],   // <1% error rate
  },
};

const BASE_URL = __ENV.API_URL || 'http://localhost:4000';

export default function () {
  const health = http.get(`${BASE_URL}/health`);
  check(health, { 'health 200': (r) => r.status === 200 });

  const services = http.get(`${BASE_URL}/api/v1/services`);
  check(services, { 'services 200': (r) => r.status === 200 });

  const track = http.get(`${BASE_URL}/api/v1/applications/track/UP-INC-2026-00000001`);
  check(track, { 'track 200': (r) => r.status === 200 });

  sleep(1);
}
