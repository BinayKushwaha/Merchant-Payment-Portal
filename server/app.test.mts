import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { once } from 'node:events';
import { createApp } from './app.mts';
import { ApplicationStore } from './store.mts';

let server: Server;
let store: ApplicationStore;
let baseUrl: string;
let clock: number;

beforeEach(async () => {
  clock = Date.parse('2026-01-20T00:00:00Z');
  const instance = createApp(':memory:', () => clock);
  store = instance.store;
  server = createServer(instance.app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  const closed = once(server, 'close');
  server.close();
  server.closeIdleConnections();
  await closed;
  store.close();
});

async function request(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const body: unknown = response.status === 204 ? undefined : await response.json();
  return { status: response.status, body };
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function login(role: string, reviewerId?: string) {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { role, ...(reviewerId ? { reviewerId } : {}) },
  });
  assert.equal(result.status, 200);
  const body = record(result.body);
  const accessToken = body['accessToken'];
  const refreshToken = body['refreshToken'];
  assert.ok(typeof accessToken === 'string');
  assert.ok(typeof refreshToken === 'string');
  return { accessToken, refreshToken };
}

const draft = {
  business: { legalName: 'Fictional Bakery', registrationNumber: 'DEMO-123' },
  owner: {
    firstName: 'Demo',
    lastName: 'Owner',
    email: 'demo@example.test',
    phone: '5550100100',
    nationalId: 'DEMO1234',
  },
  banking: {
    bankName: 'Example Bank',
    accountHolderName: 'Fictional Bakery',
    accountNumber: '00001234',
    routingNumber: '000123456',
  },
};

test('paginates and filters in SQLite after applying role visibility', async () => {
  const admin = await login('ADMIN');
  const reviewer = await login('REVIEWER', 'reviewer-1');
  const sales = await login('SALES');
  const list = async (token: string, query: string) => {
    const result = await request(`/api/applications?${query}`, { token });
    assert.equal(result.status, 200);
    const page = record(result.body);
    assert.ok(Array.isArray(page['items']));
    return { items: page['items'].map(record), totalItems: page['totalItems'] };
  };
  const first = await list(
    admin.accessToken,
    'page=1&pageSize=2&sortBy=businessName&direction=asc',
  );
  const second = await list(
    admin.accessToken,
    'page=2&pageSize=2&sortBy=businessName&direction=asc',
  );
  assert.equal(first.totalItems, 4);
  assert.deepEqual(
    first.items.map((item) => item['id']),
    ['app-4', 'app-2'],
  );
  assert.deepEqual(
    second.items.map((item) => item['id']),
    ['app-3', 'app-1'],
  );
  assert.deepEqual(
    (await list(reviewer.accessToken, 'page=1&pageSize=10&sortBy=businessName')).items.map(
      (item) => item['id'],
    ),
    ['app-2', 'app-3'],
  );
  assert.deepEqual(
    (await list(sales.accessToken, 'search=blue&status=SUBMITTED')).items.map((item) => item['id']),
    ['app-2'],
  );
  assert.equal((await list(sales.accessToken, 'search=meadow')).totalItems, 0);
  const created = await request('/api/applications', {
    method: 'POST',
    token: sales.accessToken,
    body: {},
  });
  const id = record(created.body)['id'];
  assert.ok(typeof id === 'string');
  assert.equal(
    (
      await request(`/api/applications/${id}/draft`, {
        method: 'PUT',
        token: sales.accessToken,
        body: { ...draft, business: { ...draft.business, legalName: 'Café Demo' } },
      })
    ).status,
    200,
  );
  assert.equal(
    (await list(sales.accessToken, `search=${encodeURIComponent('CAFÉ')}`)).totalItems,
    1,
  );
  assert.equal(
    (await request('/api/applications?pageSize=101', { token: admin.accessToken })).status,
    400,
  );
  assert.equal(
    (await request('/api/applications?sortBy=businessName%20DESC', { token: admin.accessToken }))
      .status,
    400,
  );
  assert.equal(
    (
      await request('/api/applications?page=9007199254740991&pageSize=100', {
        token: admin.accessToken,
      })
    ).status,
    400,
  );
});

test('supports the complete workflow and enforces ownership, assignment and risk decisions', async () => {
  const sales = await login('SALES');
  const admin = await login('ADMIN');
  const reviewer1 = await login('REVIEWER', 'reviewer-1');
  const reviewer2 = await login('REVIEWER', 'reviewer-2');
  const created = await request('/api/applications', {
    method: 'POST',
    token: sales.accessToken,
    body: {},
  });
  assert.equal(created.status, 201);
  const id = record(created.body)['id'];
  assert.ok(typeof id === 'string');
  const path = `/api/applications/${id}`;
  assert.equal(
    (await request(`${path}/submit`, { method: 'POST', token: sales.accessToken, body: {} }))
      .status,
    400,
  );
  assert.equal(
    (await request(`${path}/draft`, { method: 'PUT', token: admin.accessToken, body: draft }))
      .status,
    403,
  );
  assert.equal(
    (await request(`${path}/draft`, { method: 'PUT', token: sales.accessToken, body: draft }))
      .status,
    200,
  );
  const submitted = await request(`${path}/submit`, {
    method: 'POST',
    token: sales.accessToken,
    body: {},
  });
  assert.equal(record(submitted.body)['assignedReviewerId'], null);
  assert.equal((await request(path, { token: reviewer1.accessToken })).status, 403);
  assert.equal((await request(`${path}/sensitive`, { token: sales.accessToken })).status, 403);
  const decision = { decision: 'APPROVED', notes: '', riskLevel: 'MEDIUM' };
  assert.equal(
    (await request(`${path}/review`, { method: 'POST', token: admin.accessToken, body: decision }))
      .status,
    403,
  );
  assert.equal(
    (
      await request(`${path}/assignment`, {
        method: 'PUT',
        token: sales.accessToken,
        body: { reviewerId: 'reviewer-1' },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await request(`${path}/assignment`, {
        method: 'PUT',
        token: admin.accessToken,
        body: { reviewerId: 'reviewer-2' },
      })
    ).status,
    200,
  );
  assert.equal((await request(path, { token: reviewer1.accessToken })).status, 403);
  const visible = await request(path, { token: reviewer2.accessToken });
  assert.equal(record(record(visible.body)['banking'])['accountNumberMasked'], '****1234');
  assert.ok(!JSON.stringify(visible.body).includes('00001234'));
  const sensitive = await request(`${path}/sensitive`, { token: reviewer2.accessToken });
  assert.equal(record(sensitive.body)['routingNumber'], '000123456');
  assert.equal(
    (
      await request(`${path}/review`, {
        method: 'POST',
        token: reviewer2.accessToken,
        body: { decision: 'APPROVED', notes: '' },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(`${path}/review`, {
        method: 'POST',
        token: reviewer2.accessToken,
        body: { ...decision, riskLevel: 'INVALID' },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await request(`${path}/review`, {
        method: 'POST',
        token: reviewer2.accessToken,
        body: { ...decision, decision: 'REJECTED' },
      })
    ).status,
    400,
  );
  const reviewed = await request(`${path}/review`, {
    method: 'POST',
    token: reviewer2.accessToken,
    body: decision,
  });
  assert.equal(reviewed.status, 200);
  const result = record(reviewed.body);
  assert.equal(result['status'], 'APPROVED');
  assert.ok(Array.isArray(result['reviews']));
  assert.equal(record(result['reviews'][0])['riskLevel'], 'MEDIUM');
  assert.ok(Array.isArray(result['riskHistory']));
  assert.equal(record(result['riskHistory'][0])['reviewerId'], 'reviewer-2');
  assert.equal(
    (
      await request(`${path}/review`, {
        method: 'POST',
        token: reviewer2.accessToken,
        body: decision,
      })
    ).status,
    409,
  );
  assert.equal(
    record((await request(path, { token: admin.accessToken })).body)['status'],
    'APPROVED',
  );
});

test('expires and rotates mock tokens, and revokes sessions on logout', async () => {
  const session = await login('SALES');
  assert.equal((await request('/api/applications')).status, 401);
  clock += 5 * 60 * 1000;
  assert.equal((await request('/api/applications', { token: session.accessToken })).status, 401);
  const refreshed = await request('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: session.refreshToken },
  });
  assert.equal(refreshed.status, 200);
  const rotated = record(refreshed.body);
  const accessToken = rotated['accessToken'];
  const refreshToken = rotated['refreshToken'];
  assert.ok(typeof accessToken === 'string');
  assert.ok(typeof refreshToken === 'string');
  assert.notEqual(refreshToken, session.refreshToken);
  assert.equal(
    (
      await request('/api/auth/refresh', {
        method: 'POST',
        body: { refreshToken: session.refreshToken },
      })
    ).status,
    401,
  );
  assert.equal(
    (await request('/api/auth/logout', { method: 'POST', token: accessToken, body: {} })).status,
    204,
  );
  assert.equal(
    (await request('/api/auth/refresh', { method: 'POST', body: { refreshToken } })).status,
    401,
  );
  const expiring = await login('SALES');
  clock += 30 * 60 * 1000;
  assert.equal(
    (
      await request('/api/auth/refresh', {
        method: 'POST',
        body: { refreshToken: expiring.refreshToken },
      })
    ).status,
    401,
  );
});

test('records an assigned reviewer rejection and risk assessment', async () => {
  const reviewer = await login('REVIEWER', 'reviewer-1');
  const result = await request('/api/applications/app-2/review', {
    method: 'POST',
    token: reviewer.accessToken,
    body: { decision: 'REJECTED', notes: 'Incomplete information', riskLevel: 'HIGH' },
  });
  assert.equal(result.status, 200);
  const application = record(result.body);
  assert.equal(application['status'], 'REJECTED');
  assert.ok(Array.isArray(application['reviews']));
  assert.equal(record(application['reviews'][0])['notes'], 'Incomplete information');
  assert.equal(record(application['reviews'][0])['riskLevel'], 'HIGH');
  assert.ok(Array.isArray(application['riskHistory']));
  assert.equal(record(application['riskHistory'][1])['level'], 'HIGH');
});

test('persists SQLite applications across store restarts without reseeding', () => {
  const directory = mkdtempSync(join(tmpdir(), 'merchant-portal-test-'));
  const path = join(directory, 'applications.sqlite');
  try {
    const first = new ApplicationStore(path);
    const application = first.create(
      { id: 'sales-1', displayName: 'Sales Demo', role: 'SALES' },
      new Date(clock).toISOString(),
    );
    application.data = draft;
    first.save(application);
    first.close();
    const second = new ApplicationStore(path);
    try {
      assert.deepEqual(second.get(application.id)?.data, draft);
      assert.equal(
        second.list(
          { id: 'admin-1', displayName: 'Admin Demo', role: 'ADMIN' },
          {
            page: 1,
            pageSize: 10,
            search: '',
            status: '',
            sortBy: 'businessName',
            direction: 'asc',
          },
        ).totalItems,
        5,
      );
    } finally {
      second.close();
    }
  } finally {
    unlinkSync(path);
    rmdirSync(directory);
  }
});
