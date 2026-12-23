import { PrismaClient } from '../generated/client';

export * from '../generated/client';
export { Prisma } from '../generated/client';

export type Tx = import('../generated/client').Prisma.TransactionClient;

export interface CreatePrismaClientOptions {
  datasourceUrl?: string;
  logQueries?: boolean;
}

export function createPrismaClient(options: CreatePrismaClientOptions = {}): PrismaClient {
  return new PrismaClient({
    ...(options.datasourceUrl ? { datasourceUrl: options.datasourceUrl } : {}),
    log: options.logQueries ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

let defaultClient: PrismaClient | undefined;

export function getDefaultPrismaClient(): PrismaClient {
  if (!defaultClient) {
    defaultClient = createPrismaClient();
  }
  return defaultClient;
}
