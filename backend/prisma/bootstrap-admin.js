const { PrismaClient } = require('@prisma/client');
const { hashPassword } = require('../src/lib/password');
const prisma = new PrismaClient();

async function main() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const displayName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'ผู้ดูแลระบบ';
  if (!email || !password || password.length < 12) {
    throw new Error('กำหนด BOOTSTRAP_ADMIN_EMAIL และ BOOTSTRAP_ADMIN_PASSWORD (อย่างน้อย 12 ตัวอักษร) ก่อนรัน');
  }
  const existingAdmin = await prisma.user.findFirst({ where: { role: 'SYSTEM_ADMIN', active: true }, select: { id: true } });
  if (existingAdmin) throw new Error('พบ SYSTEM_ADMIN ที่ใช้งานได้แล้ว; ยกเลิกเพื่อป้องกันการเขียนทับบัญชี');
  const existingEmail = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existingEmail) throw new Error('อีเมลนี้ถูกใช้แล้ว; ใช้บัญชีใหม่สำหรับผู้ดูแลระบบ');
  const created = await prisma.user.create({
    data: { email, displayName, passwordHash: await hashPassword(password), role: 'SYSTEM_ADMIN' },
    select: { id: true, email: true, displayName: true, role: true },
  });
  console.log(`Created initial system administrator: ${created.email} (${created.id})`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
