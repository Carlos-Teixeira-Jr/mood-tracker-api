const test = require('node:test');
const assert = require('node:assert/strict');
const migrate = require('../scripts/migrate-production.cjs');
const production = {
  VERCEL: '1',
  VERCEL_ENV: 'production',
  VERCEL_GIT_COMMIT_REF: 'main',
  DATABASE_URL: 'test',
  DIRECT_URL: 'test',
};
test('no production migrations in preview or local builds', () => {
  for (const VERCEL_ENV of ['preview', 'development', undefined])
    migrate({ ...production, VERCEL_ENV }, assert.fail);
});
test('rejects unexpected branch or missing direct URL', () => {
  for (const patch of [
    { VERCEL_GIT_COMMIT_REF: 'feature' },
    { DIRECT_URL: '' },
  ])
    assert.throws(
      () => migrate({ ...production, ...patch }, assert.fail),
      /Expected/,
    );
});
test('main runs migrate deploy and propagates migration failure', () => {
  assert.throws(
    () =>
      migrate(production, (_, args) => {
        assert.deepEqual(args.slice(-2), ['migrate', 'deploy']);
        throw Error('migration failed');
      }),
    /migration failed/,
  );
});
