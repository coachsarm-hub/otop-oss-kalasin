# OTOP One Stop Service — Operational Runbook (Phase 4)

เอกสารแนวทางปฏิบัติการสำหรับช่วง Pilot, การสำรอง/กู้คืนข้อมูล และการตรวจสอบก่อนเปิดใช้งานจริง

## 0. Admin configuration release
- Railway API `preDeployCommand` runs `npm run db:deploy`; verify the `202612040005_admin_configuration` migration is applied before using `/admin/settings`.
- Configure a dedicated `SETTINGS_ENCRYPTION_KEY` containing 64 random hexadecimal characters. If omitted, the app derives the encryption key from `JWT_SECRET`; rotate integration API keys again after rotating `JWT_SECRET`.
- Super Admin can set the RAG model/API key, email template, service forms, and CMS drafts from `/admin/settings`. Secrets are write-only and stored using AES-256-GCM.
- Staff invitation emails remain manual one-time links. The email sender provider is stored as configuration only; no contact data or invitation token is sent to an external email service.
- Staff workbook import reads only district and username columns and ignores the password column. Add verified email addresses before generating 24-hour one-time password setup links.
- Organization importer accepts `.xlsx` and UTF-8 `.csv`. Service report exports include CSV, `.xlsx`, and print-to-PDF.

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

## 3. เกณฑ์ตรวจรับช่วง Pilot (QA & Security Checklist)
- [ ] **RBAC & Data Scope:** ทดสอบสิทธิ์ทั้ง 6 บทบาท ไม่สามารถเข้าถึงข้อมูลข้ามอำเภอหรือข้ามกิจการได้
- [ ] **PDPA:** ตรวจ Privacy Notice, การลบ/ปิดบัญชีตาม retention และไม่บันทึกข้อมูลอ่อนไหวลง log
- [ ] **Load & Performance:** ทดสอบ Load Test ตามเป้า Concurrent Users/RPS และตรวจความเร็วหน้าแรก (LCP)
- [ ] **OHK Shop & RAG:** ยืนยันว่า OHK อยู่ในโหมด `LINK_ONLY` จนกว่าจะมี API contract และ RAG ปิดด้วย `503` จนกว่าจะตั้งค่า Vector Store และสิทธิ์เอกสารครบ
