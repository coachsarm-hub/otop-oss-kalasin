# OTOP One Stop Service — Operational Runbook (Phase 4)

เอกสารแนวทางปฏิบัติการสำหรับช่วง Pilot, การสำรอง/กู้คืนข้อมูล และการตรวจสอบก่อนเปิดใช้งานจริง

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
