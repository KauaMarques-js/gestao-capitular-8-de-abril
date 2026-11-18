import { config } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig, env } from 'prisma/config';
config({ quiet: true, path: resolve(process.cwd(), '../../.env') });
export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations' }, datasource: { url: env('MIGRATION_DATABASE_URL') } });