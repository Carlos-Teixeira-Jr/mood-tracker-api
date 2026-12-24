const { execFileSync } = require('node:child_process');

function migrate(env, run) {
  if (env.VERCEL_ENV !== 'production') {
    console.log('Skipping database changes outside production');
    return;
  }
  if (
    env.VERCEL !== '1' ||
    env.VERCEL_GIT_COMMIT_REF !== 'main' ||
    !env.DIRECT_URL ||
    !env.DATABASE_URL
  ) {
    throw new Error(
      'Expected a Vercel production build of main with database URLs',
    );
  }
  run(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    { stdio: 'inherit' },
  );
}
if (require.main === module) migrate(process.env, execFileSync);
module.exports = migrate;
