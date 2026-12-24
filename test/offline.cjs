// Run after npm run build. Uses a disposable local PostgreSQL instance only.
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();
async function test() {
  const password = randomUUID();
  const container = docker(
    'run',
    '--rm',
    '-d',
    '-p',
    '127.0.0.1::5432',
    '-e',
    'POSTGRES_PASSWORD=' + password,
    '--tmpfs',
    '/var/lib/postgresql/data',
    'postgres:16',
  );
  let app;
  try {
    const port = docker('port', container, '5432/tcp').split(':').pop();
    assert.match(port, /^\d+$/);
    process.env.DATABASE_URL = process.env.DIRECT_URL =
      'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/postgres';
    process.env.JWT_SECRET = randomUUID();
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      try {
        docker(
          'exec',
          container,
          'pg_isready',
          '-h',
          '127.0.0.1',
          '-U',
          'postgres',
        );
        break;
      } catch {}
    }
    execFileSync(
      process.execPath,
      ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
      { stdio: 'inherit' },
    );
    const { NestFactory } = require('@nestjs/core');
    app = await NestFactory.create(require('../dist/src/app.module').AppModule, {
      logger: false,
      abortOnError: false,
    });
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl();
    async function request(path, token, body, status = body ? 201 : 200) {
      const res = await fetch(url + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, status, path + ' ' + res.status);
      return res.json();
    }
    const register = async (name) =>
      (
        await request('/auth/register', '', {
          name,
          email: name + '@example.org',
          password: randomUUID(),
        })
      ).access_token;
    const token = await register('test');
    const other = await register('other');
    const snapshot = () => request('/sync', token);
    const userId = (await snapshot()).profile.id;
    const op = (kind, data, target) => ({
      id: randomUUID(),
      kind,
      data,
      target,
      userId,
    });
    const push = (body) => request('/sync', token, body);
    const med = op('medication.create', { name: 'A' });
    await Promise.all([push(med), push(med)]);
    await request('/sync', other, med, 400);
    const routine = op('routine.create', {
      title: 'B',
      schedules: [{ time: '12:00' }],
    });
    await push(routine);
    await push(
      op('routine.update', { schedules: [{ time: '11:00' }] }, routine.id),
    );
    const entry = op('checkin', {
      date: '2026-12-24',
      mood: { score: 7 },
      medications: [{ medicationId: med.id }],
      routines: [{ routineId: routine.id }],
    });
    await push(entry);
    await push(op('checkin', { ...entry.data, mood: { score: 8 } }));
    await push(entry);
    const state = await snapshot();
    assert.equal(state.medications.length, 1);
    assert.equal(state.routines[0].schedules[0].time, '11:00');
    assert.equal(state.checkins.length, 1);
    assert.equal(state.checkins[0].mood.score, 8);
    assert.equal(state.checkins[0].medicationLogs.length, 1);
    const otherState = await request('/sync', other);
    assert.equal(otherState.checkins.length, 0);
    await request(
      '/sync',
      other,
      { ...entry, userId: otherState.profile.id },
      400,
    );
    await push(op('medication.delete', {}, med.id));
    assert.equal((await snapshot()).medications.length, 0);
    console.log('Sync integration OK');
  } finally {
    try {
      await app?.close();
    } finally {
      docker('stop', '-t', '1', container);
    }
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
