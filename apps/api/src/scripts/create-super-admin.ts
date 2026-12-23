/* eslint-disable no-console */
import { createPrismaClient } from '@queueless/database';
import bcrypt from 'bcryptjs';

async function main(): Promise<void> {
  const email = (process.env.SUPER_ADMIN_EMAIL ?? 'admin@queueless.app').trim().toLowerCase();
  const password = process.env.SUPER_ADMIN_PASSWORD ?? 'SuperAdmin!234';
  const name = process.env.SUPER_ADMIN_NAME ?? 'QueueLess Admin';

  if (password.length < 8) {
    throw new Error('SUPER_ADMIN_PASSWORD must be at least 8 characters');
  }

  const prisma = createPrismaClient({ datasourceUrl: process.env.DIRECT_URL ?? process.env.DATABASE_URL });
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.upsert({
      where: { email },
      update: { name, passwordHash, emailVerifiedAt: new Date() },
      create: { email, name, passwordHash, emailVerifiedAt: new Date() },
    });
    await prisma.platformAdmin.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });
    console.log(`Super admin ready: ${email} (userId ${user.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
