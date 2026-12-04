# OTOP One Stop Service — Operational Runbook (Phase 4)

เอกสารแนวทางปฏิบัติการสำหรับช่วง Pilot, การสำรอง/กู้คืนข้อมูล และการตรวจสอบก่อนเปิดใช้งานจริง

## 0. Admin configuration & production release
- Railway API `preDeployCommand` runs `npm run db:deploy`; verify migrations through `202612040006_performance_indexes` are applied before opening traffic.
- Configure a dedicated `SETTINGS_ENCRYPTION_KEY` containing 64 random hexadecimal characters. If omitted, the app derives the encryption key from `JWT_SECRET`; rotate integration API keys again after rotating `JWT_SECRET`.
- In `NODE_ENV=production`, `JWT_SECRET` must be at least 32 characters or the API process will exit on startup.
- Super Admin can set the RAG model/API key, Resend email config, email templates, service forms, and CMS drafts from `/admin/settings`. Secrets are write-only and stored using AES-256-GCM.
- When `RESEND_API_KEY` and `EMAIL_FROM` are configured and `npm run worker` is running, staff invitation links and service request notifications are sent via Resend; if unconfigured, `EMAIL` jobs are skipped safely and invitation links remain available for manual copy.
- Staff workbook import reads only district and username columns and ignores the password column. Add verified email addresses before generating 24-hour one-time password setup links.
- Organization importer accepts `.xlsx` and UTF-8 `.csv` and automatically chunks files larger than 1,000 rows into 1,000-row batches. Service report exports include CSV, `.xlsx`, and print-to-PDF.

## 1. การตรวจสอบสถานะระบบ (Health & Readiness)
- **Liveness:** `GET /health` → คืน `200 { status: "ok" }`
- **Readiness:** `GET /ready` → ตรวจสอบการเชื่อมต่อ PostgreSQL (`SELECT 1`) และจำนวนงานใน `BackgroundJob` (คืน `503` หากฐานข้อมูลไม่พร้อม)
- **Notification Worker:** คิวงานเก็บใน PostgreSQL ตาราง `BackgroundJob`; รัน worker แยก process ด้วย `cd backend && npm run worker` เพื่อ claim งานแบบ `SKIP LOCKED` และ retry จนถึง dead-letter status `FAILED`

## 2. แผนสำรองและซ้อมกู้คืนฐานข้อมูล (Backup & Restore Drill)
1. **สำรองข้อมูล PostgreSQL (ไฟล์ dump ตัวอย่างยังไม่เข้ารหัส ต้องเข้ารหัสก่อนส่งไปเก็บนอกเครื่อง):**
   ```sh
   pg_dump "$DATABASE_URL" --format=custom --file=backup_$(date +%Y%m%d_%H%M).dump
   ```
2. **ซ้อมกู้คืนลงฐานข้อมูลทดสอบ (Restore Drill):**
   ```sh
   createdb otop_oss_restore_test
   pg_restore --clean --if-exists --dbname=otop_oss_restore_test backup_YYYYMMDD_HHMM.dump
   ```
3. **ตรวจหลังการกู้คืน:** ตรวจสอบจำนวนแถวใน `Amphoe` (ต้องได้ 18 แถว), `ServiceRequest` และ `AuditLog` ให้ตรงกับก่อนสำรอง

## 3. เกณฑ์ตรวจรับและปฏิบัติการ Production (QA, PDPA & Security Checklist)
- [ ] **RBAC & Data Scope:** ทดสอบสิทธิ์ทั้ง 6 บทบาท ไม่สามารถเข้าถึงข้อมูลข้ามอำเภอหรือข้ามกิจการได้
- [ ] **Object Storage & Malware Scan:** ตั้ง `OBJECT_STORAGE_PROVIDER=s3` พร้อม `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` และ `MALWARE_SCAN_WEBHOOK_URL` ก่อนขยาย API หลาย instance
- [ ] **PDPA & Retention:** ตั้ง schedule รัน `cd backend && npm run db:retention` (หรือเรียก `POST /api/v1/admin/maintenance/retention` โดย `SYSTEM_ADMIN`) เพื่อล้าง session/invitation/job เก่าตาม `PDPA_RETENTION_DAYS` และทดสอบ `GET /api/v1/auth/my-data`
- [ ] **Load & Performance:** ทดสอบ Load Test ตามเป้า Concurrent Users/RPS และตรวจความเร็วหน้าแรก (LCP)
- [ ] **OHK Shop & RAG:** คง OHK ไว้ที่ `LINK_ONLY` จนกว่าจะได้รับ OpenAPI contract และตั้ง `OHK_CONTRACT_APPROVED=true` + `OHK_CATALOG_SEARCH_PATH` / `OHK_PRODUCT_SYNC_PATH`; ตรวจเอกสาร RAG ที่อนุมัติ (`INDEXED`) และตั้ง `OPENAI_API_KEY` หากต้องการสรุปคำตอบอัตโนมัติ
