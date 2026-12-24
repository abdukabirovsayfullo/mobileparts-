import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';

test('PIN login, server lockout and owner-only user management', async (context) => {
  const originalCwd = process.cwd();
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mobileparts-auth-'));
  process.chdir(tempRoot);
  process.env.POS_OWNER_PIN = '9876';
  context.after(() => {
    process.chdir(originalCwd);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  const { authRouter } = await import(`./auth.ts?test=${Date.now()}`);
  const app = express();
  // The fixture supplies distinct client addresses through a trusted local proxy.
  app.set("trust proxy", "loopback");
  app.use(express.json());
  app.use('/auth', authRouter);
  const server = app.listen(0);
  context.after(() => server.close());
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/auth`;

  const publicUsers = await fetch(`${base}/users`).then(response => response.json()) as { users: Array<{ id: string }> };
  assert.equal(publicUsers.users[0]?.id, 'owner');

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await fetch(`${base}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.10' },
      body: JSON.stringify({ userId: 'owner', pin: '0000' })
    });
    assert.equal(response.status, attempt === 5 ? 429 : 401);
  }

  const ownerLogin = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.11' },
    body: JSON.stringify({ userId: 'owner', pin: '9876' })
  });
  assert.equal(ownerLogin.status, 200);
  const ownerCookie = ownerLogin.headers.get('set-cookie');
  assert(ownerCookie?.includes('HttpOnly'));

  const createWorker = await fetch(`${base}/manage/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie || '' },
    body: JSON.stringify({ name: 'Test Kassir', pin: '4831' })
  });
  assert.equal(createWorker.status, 201);
  const created = await createWorker.json() as { user: { id: string } };

  const createTechnician = await fetch(`${base}/manage/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: ownerCookie || '' },
    body: JSON.stringify({ name: 'Test Usta', pin: '2468', role: 'technician' })
  });
  assert.equal(createTechnician.status, 201);
  const technician = await createTechnician.json() as { user: { role: string } };
  assert.equal(technician.user.role, 'technician');

  const workerLogin = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: created.user.id, pin: '4831' })
  });
  const workerCookie = workerLogin.headers.get('set-cookie');
  const forbidden = await fetch(`${base}/manage/users`, { headers: { Cookie: workerCookie || '' } });
  assert.equal(forbidden.status, 403);

  // Oson PIN qabul qilinmaydi.
  for (const pin of ['1111', '1234', '9876', '1212']) {
    const weak = await fetch(`${base}/manage/users`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ownerCookie || '' }, body: JSON.stringify({ name: 'Oson', pin }) });
    assert.equal(weak.status, 400, pin);
  }

  // Rahbar PINini almashtirish: joriy PIN shart, kamida 6 xona; boshqa qurilmadagi sessiya yopiladi.
  const otherDevice = (await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.12' }, body: JSON.stringify({ userId: 'owner', pin: '9876' }) })).headers.get('set-cookie') || '';
  const patchOwner = (body: object) => fetch(`${base}/manage/users/owner`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: ownerCookie || '' }, body: JSON.stringify(body) });
  assert.equal((await patchOwner({ pin: '5830' })).status, 400);
  assert.equal((await patchOwner({ pin: '583019' })).status, 403);
  assert.equal((await patchOwner({ pin: '583019', currentPin: '0000' })).status, 403);
  assert.equal((await patchOwner({ pin: '583019', currentPin: '9876' })).status, 200);
  assert.equal((await fetch(`${base}/me`, { headers: { Cookie: ownerCookie || '' } })).status, 200);
  assert.equal((await fetch(`${base}/me`, { headers: { Cookie: otherDevice } })).status, 401);
  const relogin = await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.13' }, body: JSON.stringify({ userId: 'owner', pin: '583019' }) });
  assert.equal(relogin.status, 200);

  // Qulf har safar uzayadi: ikkinchi 5 xatodan keyin 120 soniya.
  const fail = () => fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.20' }, body: JSON.stringify({ userId: 'owner', pin: '0000' }) });
  for (let i = 0; i < 5; i += 1) await fail();
  const first = await (await fail()).json() as { retryAfter?: number };
  assert.ok(first.retryAfter && first.retryAfter <= 60);

  const authFile = JSON.parse(fs.readFileSync(path.join(tempRoot, 'data', 'auth.json'), 'utf8')) as { users: Array<Record<string, unknown>> };
  assert.equal('pin' in authFile.users[0], false);
  assert.match(String(authFile.users[0].pinHash), /^scrypt\$/);
});
