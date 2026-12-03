// Seed reference data only. District names/count verified against the Kalasin CDD official website.
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const kalasinAmphoes = [
  ['4601', 'เมืองกาฬสินธุ์'], ['4602', 'นามน'], ['4603', 'กมลาไสย'],
  ['4604', 'ร่องคำ'], ['4605', 'กุฉินารายณ์'], ['4606', 'เขาวง'],
  ['4607', 'ยางตลาด'], ['4608', 'ห้วยเม็ก'], ['4609', 'สหัสขันธ์'],
  ['4610', 'คำม่วง'], ['4611', 'ท่าคันโท'], ['4612', 'หนองกุงศรี'],
  ['4613', 'สมเด็จ'], ['4614', 'ห้วยผึ้ง'], ['4615', 'สามชัย'],
  ['4616', 'นาคู'], ['4617', 'ดอนจาน'], ['4618', 'ฆ้องชัย'],
];

async function main() {
  for (const [code, nameTh] of kalasinAmphoes) {
    await prisma.amphoe.upsert({
      where: { code },
      update: { nameTh, provinceCode: '46', active: true },
      create: { code, nameTh, provinceCode: '46' },
    });
  }
  console.log(`Upserted ${kalasinAmphoes.length} Kalasin amphoe reference rows.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
