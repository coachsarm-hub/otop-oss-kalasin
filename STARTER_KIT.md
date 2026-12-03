# OTOP OSS Starter Kit — วิธีพัฒนาต่อ

โค้ดตัวอย่างสำหรับเริ่มทำงานในโมดูลแยก ไม่ผูกกับฐานข้อมูล ERP ปัจจุบัน ประกอบด้วย Frontend, Backend API, Admin Panel, schema, local PostgreSQL/Redis และจุดต่อ OHK/RAG

## โครงสร้าง

```text
docs/otop-oss/
├── frontend/                 Next.js + TypeScript (หน้า Landing และ Admin UI)
├── backend/                  Express + JavaScript + Prisma (REST API)
├── schema.prisma             แบบจำลอง PostgreSQL
├── seed.js                   seed อำเภอและค่าอ้างอิง
├── openapi.yaml              API contract ตั้งต้น
├── ARCHITECTURE.mmd          flow ระบบ
└── docker-compose.yml        PostgreSQL/Redis สำหรับ local
```

## ลำดับเริ่มพัฒนา

1. ย้าย/clone โฟลเดอร์ `docs/otop-oss` ไปเป็น repository หรือ workspace แอปเฉพาะ ห้ามใช้ `DATABASE_URL` ของ ERP
2. รัน `docker compose up -d` จากโฟลเดอร์นี้เพื่อเปิด PostgreSQL/Redis สำหรับเครื่องพัฒนา
3. ใน `backend/` คัดลอก `.env.example` เป็น `.env`, ติดตั้ง dependencies, สร้าง Prisma Client และทบทวน schema ก่อนสร้าง migration
4. ทำ Identity/OIDC, MFA, RBAC และ data-scope middleware ก่อนเปิด API เขียนข้อมูลหรือ Admin mutation
5. ใน `frontend/` ติดตั้ง dependencies ตั้ง `NEXT_PUBLIC_API_BASE_URL` ใน `.env.local` แล้วเริ่มหน้าสาธารณะและ Admin
6. เชื่อมกับ API contract ที่ได้รับอนุมัติเท่านั้น; ทดสอบใน sandbox ก่อนเปิดข้อมูลจริง

## ตัวอย่างคำสั่ง

```sh
docker compose up -d
cd backend
cp .env.example .env
npm install
npm run db:generate
npm run dev
```

อีกหน้าต่างหนึ่ง:

```sh
cd frontend
npm install
npm run dev
```

## โมดูลที่จัดเตรียมแล้ว

- หน้า Landing responsive ใช้ภาพ mockup ที่ผู้ใช้ระบุไว้ที่ `frontend/public/images/otop-kalasin-landing.png`
- Admin Panel starter: ภาพรวม, คำขอ, Landing Page, RAG, OHK, ผู้ใช้/สิทธิ์ และ audit (เป็น UI scaffold ยังไม่ใช่ระบบ production)
- Backend: health, รายชื่อพื้นที่, OHK status/URL validation, RAG query placeholder และรายการโมดูล Admin
- Prisma: อำเภอ, ผู้ใช้/กิจการ/คำขอ, OHK link, audit, grant สิทธิ์, หน้า Landing และ metadata/chunks สำหรับ RAG

## เขตปกครองกาฬสินธุ์

seed และ endpoint `/api/v1/areas` ใช้ 18 อำเภอ: เมืองกาฬสินธุ์, นามน, กมลาไสย, ร่องคำ, กุฉินารายณ์, เขาวง, ยางตลาด, ห้วยเม็ก, สหัสขันธ์, คำม่วง, ท่าคันโท, หนองกุงศรี, สมเด็จ, ห้วยผึ้ง, สามชัย, นาคู, ดอนจาน, ฆ้องชัย. รายชื่อและจำนวนตรวจจากเว็บไซต์สำนักงานพัฒนาชุมชนจังหวัดกาฬสินธุ์ (ลิงก์ใน `BLUEPRINT.md`). ชื่อรหัส ISO-like ที่ seed เป็นรหัสภายในชุดเริ่มต้น ควรเทียบรหัสราชการ/API กลางก่อน production.

## OHK Shop

ขณะนี้ implement เป็น `LINK_ONLY` และ allowlist HTTPS host `new.ohk-shop.com` เท่านั้น ไม่มีการเดา endpoint, ส่ง credential, อ่านราคา/สต็อก, สั่งซื้อ หรือซิงก์สถานะ ต้องขอ OpenAPI, auth, scopes, webhook/event schema, rate limit, sandbox และหนังสืออนุญาตจากผู้ดูแล OHK ก่อน แล้วจึงเพิ่ม adapter แบบ queue/retry/idempotency โดยเก็บ secret ใน secret manager.

## RAG และสิทธิ์ข้อมูล

RAG endpoint ปิดด้วย `503 RAG_NOT_CONFIGURED` โดยตั้งใจ ต้องทำ authentication และตรวจสิทธิ์ที่ backend ก่อน retrieval ทุกครั้ง; กรองเอกสารตาม PUBLIC/STAFF/อำเภอและองค์กร; แยกดัชนี/namespace ที่จำเป็น; audit การค้น; อ้างอิงเอกสารที่ใช้ตอบ; ปฏิเสธเมื่อไม่พบหลักฐาน. เลือก vector database/embedding หลังประเมินที่ตั้งข้อมูล, PDPA, ค่าใช้จ่าย และสัญญาผู้ให้บริการ. Schema ปัจจุบันเก็บ metadata/chunks แต่ยังไม่เปิด vector extension.

## สิทธิ์ Admin เป้าหมาย

`SYSTEM_ADMIN` จัดการการตั้งค่าทางเทคนิค (ไม่อ่านธุรกิจโดยอัตโนมัติ), `CENTRAL_OFFICER` ภาพรวม/นโยบายที่ได้รับมอบหมาย, `PROVINCE_OFFICER` ขอบเขตจังหวัด, `AMPHOE_OFFICER` เฉพาะอำเภอที่ได้รับสิทธิ์, `ENTREPRENEUR` เฉพาะกิจการที่ผูกไว้, `CONTENT_EDITOR` แก้ Landing draft; สิทธิ์ publish ควรแยกผู้ตรวจ/ผู้อนุมัติ. ทุก mutation ต้องมี authorization ฝั่ง server และ audit.

## สถานะ

เป็น starter kit สำหรับพัฒนาต่อ ไม่ใช่ production-ready: ยังไม่มี sign-in/authorization middleware, การบันทึก CRUD จริง, object storage, queue worker, vector retriever, migration ที่ผ่านการทบทวน, pipeline CI/CD, deployment หรือ security/load verification. ก่อน production ให้ทำ security/privacy review, load/capacity targets, backup/restore drill และยืนยัน workflow กับ พช.
