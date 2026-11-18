import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from './generated/prisma/client';
import { config } from 'dotenv';
import { resolve } from 'node:path';

config({ path: resolve(process.cwd(), '../../.env'), quiet: true });

@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL ausente.');
    if (new URL(connectionString).username !== 'capitular_app') throw new Error('Use o papel de aplicação.');
    super({ adapter: new PrismaPg({ connectionString }) });
  }
  async onModuleDestroy() { await this.$disconnect(); }

  async scoped<T>(chapterId: string, run: (tx: Prisma.TransactionClient) => Promise<T>, serializable = false): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.$transaction(async tx => {
          await tx.$queryRaw`SELECT set_config('app.chapter_id', ${chapterId}, true)`;
          return run(tx);
        }, { isolationLevel: serializable ? 'Serializable' : 'ReadCommitted', timeout: 15000 });
      } catch (error) {
        if (!(serializable && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt < 2)) throw error;
      }
    }
  }
}
@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
