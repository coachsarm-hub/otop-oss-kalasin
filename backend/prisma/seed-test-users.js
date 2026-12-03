// One-time creation of synthetic role accounts. Never run against a real-user database.
const crypto = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { hashPassword } = require('../src/lib/password');

const prisma = new PrismaClient();
const REQUIRED_ROLES = ['ENTREPRENEUR', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'CONTENT_EDITOR'];
const DISTRICTS = [
  ['4601', 'เมืองกาฬสินธุ์'], ['4602', 'นามน'], ['4603', 'กมลาไสย'], ['4604', 'ร่องคำ'],
  ['4605', 'กุฉินารายณ์'], ['4606', 'เขาวง'], ['4607', 'ยางตลาด'], ['4608', 'ห้วยเม็ก'],
  ['4609', 'สหัสขันธ์'], ['4610', 'คำม่วง'], ['4611', 'ท่าคันโท'], ['4612', 'หนองกุงศรี'],
  ['4613', 'สมเด็จ'], ['4614', 'ห้วยผึ้ง'], ['4615', 'สามชัย'], ['4616', 'นาคู'],
  ['4617', 'ดอนจาน'], ['4618', 'ฆ้องชัย'],
];

function randomPassword() {
  return `${crypto.randomBytes(18).toString('base64url')}!aA7`;
}

async function main() {
  const seedSecret = process.env.TEST_USERS_SEED_SECRET;
  const expectedSecret = process.env.TEST_USERS_SEED_SECRET_CONFIRM;
  if (!seedSecret || seedSecret.length < 32 || seedSecret !== expectedSecret) {
    throw new Error('กำหนด TEST_USERS_SEED_SECRET ความยาวอย่างน้อย 32 ตัวอักษร และ TEST_USERS_SEED_SECRET_CONFIRM ให้ตรงกัน');
  }
  if (process.env.NODE_ENV !== 'production' && process.env.ALLOW_TEST_USER_SEED !== 'true') {
    throw new Error('การ seed ผู้ใช้ทดสอบต้องรันบน Railway โดยตั้ง NODE_ENV=production หรือ ALLOW_TEST_USER_SEED=true');
  }

  const adminCount = await prisma.user.count({ where: { role: 'SYSTEM_ADMIN', active: true } });
  if (adminCount < 1) throw new Error('ไม่พบ SYSTEM_ADMIN ที่ใช้งานอยู่ ยกเลิกเพื่อป้องกันการสร้างบัญชีสิทธิ์สูงโดยไม่มีผู้ดูแล');

  const priorTestUser = await prisma.user.findFirst({ where: { email: { startsWith: 'otop-test-', endsWith: '@example.com' } }, select: { id: true } });
  if (priorTestUser) throw new Error('พบผู้ใช้ทดสอบที่สร้างไว้แล้ว; สคริปต์นี้อนุญาตให้รันเพียงครั้งเดียว');

  for (const [code, nameTh] of DISTRICTS) {
    await prisma.amphoe.upsert({ where: { code }, update: { nameTh, provinceCode: '46', active: true }, create: { code, nameTh, provinceCode: '46' } });
  }

  const suffix = crypto.randomBytes(4).toString('hex');
  const definitions = [
    { role: 'ENTREPRENEUR', key: 'entrepreneur', name: 'ผู้ประกอบการทดสอบ', amphoeCode: '4601' },
    { role: 'AMPHOE_OFFICER', key: 'amphoe-officer-4601', name: 'เจ้าหน้าที่อำเภอทดสอบ • เมืองกาฬสินธุ์', amphoeCode: '4601' },
    { role: 'PROVINCE_OFFICER', key: 'province-officer', name: 'เจ้าหน้าที่จังหวัดทดสอบ' },
    { role: 'CENTRAL_OFFICER', key: 'central-officer', name: 'เจ้าหน้าที่ส่วนกลางทดสอบ' },
    { role: 'CONTENT_EDITOR', key: 'content-editor', name: 'ผู้ดูแลเนื้อหาทดสอบ' },
  ];

  const created = [];
  for (const definition of definitions) {
    const email = `otop-test-${definition.key}-${suffix}@example.com`;
    const password = randomPassword();
    const user = await prisma.user.create({
      data: {
        email,
        displayName: definition.name,
        passwordHash: await hashPassword(password),
        role: definition.role,
        amphoeCode: definition.amphoeCode || null,
      },
      select: { id: true, email: true, displayName: true, role: true, amphoeCode: true },
    });
    created.push({ ...user, password, loginUrl: `${process.env.TEST_USERS_LOGIN_URL || 'https://otop-oss-kalasin-production.up.railway.app'}/login` });
  }

  // SYSTEM_ADMIN is intentionally omitted from the test accounts; use the existing administrator.
  console.log(JSON.stringify({ note: 'Synthetic test accounts. Store these credentials securely; passwords are shown once.', users: created }, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
