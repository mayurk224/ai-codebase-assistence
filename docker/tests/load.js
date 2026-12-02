import http from 'k6/http';
import { check, sleep } from 'k6';

// Public infrastructure baseline. Authenticated chat/indexing require a separate,
// budgeted scenario with a test user; this script never calls an AI provider.
export const options = {
  stages: [
    { duration: '15s', target: 5 },
    { duration: '30s', target: 10 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<750'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const base = __ENV.BASE_URL;
  if (!base) throw new Error('Set BASE_URL to the deployed origin.');
  const params = __ENV.HOST_HEADER ? { headers: { Host: __ENV.HOST_HEADER } } : {};
  const responses = http.batch(['/healthz', '/login', '/api/auth/login-url'].map(path => ({
    method: 'GET', url: `${base}${path}`, params,
  })));
  for (const response of responses) check(response, { 'HTTP 200': r => r.status === 200 });
  sleep(1);
}
