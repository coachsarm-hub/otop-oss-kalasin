# OTOP One Stop Service — Developer Starter Kit

ชุดเริ่มต้นสำหรับพัฒนาระบบ OTOP One Stop Service จังหวัดกาฬสินธุ์ แยกจาก ERP เดิม ครอบคลุมหน้า Landing, Admin Panel, Backend API, schema ฐานข้อมูล, RAG blueprint และแนวทางเชื่อม OHK Shop

## โครงสร้าง

- `frontend/` — Next.js 14 หน้า Landing, Login, พอร์ทัลคำขอ, Admin และหน้าจัดการ Landing/RAG
- `backend/` — Express REST API, Prisma schema/migrations, seed เขตพื้นที่, persistent job worker และ file evidence storage
- `schema.prisma` — schema หลักของ starter
- `seed.js` — seed อำเภอ 18 แห่ง
- `openapi.yaml` — API contract ตั้งต้น
- `ARCHITECTURE.mmd` — flow สถาปัตยกรรม
- `STARTER_KIT.md` — รายละเอียดสิทธิ์, RAG, security, integration และขั้นตอนเริ่มพัฒนา
- `docker-compose.yml` — PostgreSQL สำหรับ local (คิวงานถาวรใช้ PostgreSQL)
- `OTOP_OSS_Developer_Starter_Kit.docx` — เอกสารรายละเอียดภาษาไทย

## เริ่มต้นรัน

เปิด PostgreSQL สำหรับพัฒนาจากโฟลเดอร์นี้:

```sh
docker compose up -d
```

Frontend:

```sh
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Backend:

```sh
cd backend
cp .env.example .env
npm install
npm run db:generate
npm run db:deploy
npm run db:seed
# ตั้ง BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD ชั่วคราว แล้วรันเพียงครั้งแรก
npm run db:bootstrap-admin
npm run dev
```

ใช้ฐานข้อมูลและ secrets แยกจาก ERP ทุกสภาพแวดล้อม

ขั้นตอนขึ้น staging ออนไลน์ดูที่ [DEPLOY_STAGING.md](DEPLOY_STAGING.md)

## รายชื่อเขตบริการ

จากเว็บไซต์สำนักงานพัฒนาชุมชนจังหวัดกาฬสินธุ์ ตรวจยืนยันรายชื่อ 18 อำเภอ: เมืองกาฬสินธุ์, นามน, กมลาไสย, ร่องคำ, กุฉินารายณ์, เขาวง, ยางตลาด, ห้วยเม็ก, สหัสขันธ์, คำม่วง, ท่าคันโท, หนองกุงศรี, สมเด็จ, ห้วยผึ้ง, สามชัย, นาคู, ดอนจาน และฆ้องชัย. แหล่งข้อมูลระบุ 135 ตำบล และ 1,584 หมู่บ้าน. [หน้าอ้างอิง พช. จังหวัดกาฬสินธุ์](https://kalasin.cdd.go.th/th/content/page/index/id/16)

ข้อสังเกต: อำเภอลำดับ 16 คือ **นาคู**; คำชะอีไม่ใช่อำเภอในจังหวัดกาฬสินธุ์. รหัส `4601`–`4618` ใน seed เป็นรหัสภายใน starter ให้ตรวจเทียบรหัสราชการก่อน production.

## สถานะการใช้งานและขอบเขต

- Login ใช้ HttpOnly cookie; ต้องสร้างบัญชีผู้ใช้ที่อนุมัติแล้วในฐานข้อมูลก่อนใช้งาน
- คำขอ, Dashboard, Landing CMS, audit log และการจัดการเอกสาร RAG ทำงานผ่าน API และบันทึกใน PostgreSQL
- เอกสาร RAG ใหม่เริ่มเป็น `PENDING`; เจ้าหน้าที่ที่มีสิทธิ์ต้องตรวจและอนุมัติก่อนระบบจะนำไปค้นหา
- Worker ใช้ตาราง PostgreSQL `BackgroundJob`; ตัวส่งอีเมล/LINE ยังเป็น adapter placeholder และต้องเชื่อมบริการที่อนุมัติก่อนส่งแจ้งเตือนจริง
- ไฟล์หลักฐานจัดเก็บใน `OBJECT_STORAGE_DIR` บน local disk; การทดสอบออนไลน์ต้องผูก persistent disk หรือย้ายไป object storage ที่เหมาะสม
- OHK Shop อยู่ในโหมด `LINK_ONLY` จนได้รับ API contract, sandbox และสิทธิ์จากเจ้าของระบบ
- ก่อน production ต้องเพิ่ม malware scanning, นโยบาย PDPA/retention, identity provider/MFA, backup/restore drill, monitoring และ load targets
