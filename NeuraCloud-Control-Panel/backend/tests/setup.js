import dotenv from 'dotenv';

export default async function setup() {
  process.env.ENV_FILE = process.env.TEST_ENV_FILE ?? '.env.test';
  dotenv.config({ path: process.env.ENV_FILE, quiet: true });
  if (process.env.APP_ENV !== 'test' || !/test/.test(process.env.DB_DATABASE ?? '')) throw new Error('Test hanya boleh berjalan dengan APP_ENV=test dan nama database yang memuat "test"');
  const { migrate } = await import('../src/cli/migrate.js');
  await migrate('up', 1, () => {});
  await migrate('down', 99, () => {}); // sekaligus menguji rollback
  await migrate('up', 1, () => {});
  const { redis } = await import('../src/config/redis.js');
  const keys = await redis.keys(`${process.env.REDIS_PREFIX}:*`);
  if (keys.length) await redis.del(keys.map((k) => k.replace(`${process.env.REDIS_PREFIX}:`, '')));
  const { seed } = await import('../src/cli/seed.js');
  await seed(() => {});
  const { closeQueues } = await import('../src/jobs/queues.js');
  const { pool } = await import('../src/config/database.js');
  await closeQueues(); redis.disconnect(); await pool.end();
}
