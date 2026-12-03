# พิมพ์เขียวพัฒนา OTOP One Stop Service จังหวัดกาฬสินธุ์

**สถานะ:** ข้อเสนอเพื่อเริ่มออกแบบ/พัฒนา MVP • **รูปแบบ:** Web responsive + PWA • **กลุ่มพื้นที่:** 18 อำเภอ (รายชื่อยืนยันจากเว็บสำนักงาน พช. จังหวัดกาฬสินธุ์; ตรวจรหัสเขตกับระบบกลางก่อน production)

## 1. เป้าหมายและขอบเขต

ทำระบบกลางให้ผู้ประกอบการ OTOP ยื่นขอรับบริการ ติดตามสถานะ และเข้าถึงความรู้/ตลาดได้ ขณะที่เจ้าหน้าที่ระดับอำเภอ จังหวัด และส่วนกลางรับเรื่อง ตรวจหลักฐาน มอบหมายงาน ให้คำปรึกษา และติดตามผลได้ตามสิทธิ์

ระบบแบ่งบทบาทชัดเจน: **OTOP OSS** จัดการบริการและเคส, **OHK Shop** เป็นช่องทางซื้อขาย, **OTOP Big Data/แหล่งข้อมูลทางการ** เป็นข้อมูลอ้างอิงที่เรียกใช้ตามสิทธิ์และสัญญาเท่านั้น ระบบ OSS ไม่ถือว่าการส่ง URL สินค้าเท่ากับการสั่งซื้อสำเร็จ

### บริการ 4 ด้าน (ชื่อและ KPI ต้องยืนยันกับ พช.)

1. องค์ความรู้และพัฒนาผลิตภัณฑ์ — ให้คำปรึกษา บรรจุภัณฑ์ เรื่องเล่า/อัตลักษณ์ และแผนพัฒนาสินค้า
2. มาตรฐาน/การรับรอง — ตรวจความพร้อม แนะนำหลักฐาน และติดตามการประเมินโดยหน่วยงานที่มีอำนาจ
3. สิทธิประโยชน์/แหล่งทุน — คัดกรองข้อมูลและส่งต่อโครงการ/หน่วยงานที่เกี่ยวข้อง ไม่รับรองการอนุมัติแทนเจ้าของโครงการ
4. ตลาด/ประชาสัมพันธ์ — เตรียมความพร้อมขาย แนะนำช่องทาง เชื่อมหน้าร้าน OHK Shop และกิจกรรมตลาด

## 2. ผู้ใช้และขอบเขตข้อมูล

ผู้ประกอบการจัดการเฉพาะบัญชี/กิจการที่ผูกไว้; เจ้าหน้าที่อำเภอเห็นเคสในอำเภอที่รับผิดชอบ; เจ้าหน้าที่จังหวัดเห็นภาพรวมจังหวัดและมอบหมาย; ผู้ดูแลส่วนกลางจัดการค่าระบบและรายงานที่ได้รับอนุญาต; ผู้ดูแลระบบเทคนิคไม่ควรมีสิทธิ์อ่านข้อมูลธุรกิจโดยปริยาย

ทุกคำขอ API ต้องประเมินทั้ง role และ data scope จากฝั่ง server (เช่น organization, amphoe, province) ห้ามเชื่อ scope ที่ส่งมาจาก browser โดยไม่ตรวจสิทธิ์

## 3. สถาปัตยกรรมเป้าหมาย

- **Web/PWA:** Next.js 14 + TypeScript, responsive, WCAG-aware, ภาษาไทย, UI สำหรับผู้ประกอบการและเจ้าหน้าที่
- **API:** Node.js + Express (สอดคล้อง backend ใน workspace) แยกเป็น modular monolith ระยะแรก, REST `/api/v1`, OpenAPI, Zod validation
- **ฐานข้อมูลหลัก:** PostgreSQL + Prisma; transaction สำหรับเปลี่ยนสถานะ/เขียน audit; index ตามจังหวัด อำเภอ สถานะ และวันที่
- **Cache/queue:** Redis สำหรับ cache, rate limit และคิวงาน; งานแจ้งเตือน/สร้างรายงานทำแบบ asynchronous พร้อม retry และ dead-letter handling
- **ไฟล์:** private object storage; signed URL อายุสั้น; ตรวจชนิดไฟล์/ขนาด/มัลแวร์ก่อนเผยแพร่
- **ค้นหา/รายงาน:** เริ่มด้วย PostgreSQL full-text/read replica; เพิ่ม search engine หรือ data mart เมื่อวัดแล้วจำเป็น
- **Edge/operations:** HTTPS, CDN/WAF, reverse proxy/load balancer, logs/metrics/traces, backup และ restore drill

เริ่ม modular monolith เพื่อให้ deploy และธุรกรรมง่าย จากนั้นแยก worker หรือบริการเมื่อมีหลักฐานเรื่องโหลด/ทีม/ขอบเขตงาน ไม่ใช้ microservices ตั้งแต่วันแรก

## 4. Flow ระบบ

1. ผู้ใช้เข้าเว็บผ่าน HTTPS/WAF แล้วเข้าสู่ระบบและรับ token/session ที่ปลอดภัย
2. Frontend เรียก API พร้อมตัวตน; API ตรวจ schema, authentication, role และ data scope
3. Service layer ตรวจ business rules แล้วบันทึก PostgreSQL ภายใน transaction พร้อม audit event
4. งานแจ้งเตือน/รายงาน/ซิงก์ระบบภายนอกเข้า queue และทำซ้ำได้โดยไม่ทำรายการซ้ำ (idempotency)
5. Adapter ของ OHK Shop ใช้เฉพาะ API/URL contract ที่ได้รับยืนยัน; เก็บ external ID, สถานะซิงก์ และผลล่าสุด
6. ผู้ประกอบการติดตามสถานะจากข้อมูล OSS; สถานะการซื้อขายจริงแสดงจาก OHK เมื่อมี API ที่เชื่อถือได้เท่านั้น

## 5. กระบวนงานบริการ

รับคำขอ → ตรวจความครบถ้วน → คัดกรอง/มอบหมายตามพื้นที่และประเภทบริการ → ดำเนินงาน/ขอข้อมูลเพิ่ม → ให้ผลและหลักฐาน → ประเมินความพึงพอใจ → ปิดเคส/ติดตามผล

สถานะตั้งต้น: `DRAFT`, `SUBMITTED`, `TRIAGE`, `ASSIGNED`, `IN_PROGRESS`, `WAITING_FOR_USER`, `COMPLETED`, `CLOSED`, `REJECTED`. ทุก transition บันทึกผู้กระทำ เวลา เหตุผล และสถานะก่อน/หลัง; กำหนด SLA เป็นค่าที่ผู้ดูแลแก้ไขได้ ไม่ hardcode KPI ที่ยังไม่ยืนยัน

## 6. แบบข้อมูลหลัก

ดู `schema.prisma`: User, Organization, ServiceRequest, Assignment, ServiceEvent, Attachment, OhkShopLink, Notification, AuditLog และ Amphoe. ใช้ UUID, timestamps, foreign keys, enum ที่จำเป็น, soft delete เฉพาะกรณีมีนโยบาย retention รองรับ และเก็บไฟล์นอกฐานข้อมูล

ไม่เก็บเลขบัตรประชาชนหรือข้อมูลอ่อนไหวถ้าไม่จำเป็น; แยกข้อมูลติดต่อจากข้อมูลรายงาน; ระบุ purpose, retention, ผู้ควบคุม/ผู้ประมวลผล และ lawful basis ในการออกแบบ PDPA

## 7. API เริ่มต้น

ดู `openapi.yaml`. เส้นทางหลัก: `GET /api/v1/areas`, `GET/POST /api/v1/organizations`, `GET/POST /api/v1/service-requests`, `GET/PATCH /api/v1/service-requests/{id}`, `POST .../{id}/assignments`, `POST .../{id}/events`, `GET /api/v1/dashboard/summary`, `GET /api/v1/ohk/links`.

API ที่เปลี่ยนข้อมูลต้องตรวจ permission และ scope ที่ server, validate body/query, รองรับ pagination, idempotency ตามความเหมาะสม และคืน error format เดียวกัน หลีกเลี่ยงส่งข้อมูลส่วนบุคคลใน URL/log

## 8. ความปลอดภัยและความเป็นส่วนตัว

- บังคับ HTTPS/TLS; secrets ใน secret manager; แยก dev/staging/prod และแยกฐานข้อมูลจาก ERP
- Authentication ใช้ OIDC/ผู้ให้บริการที่หน่วยงานอนุมัติได้; หากใช้รหัสผ่านให้ hash ด้วย Argon2id/bcrypt, MFA สำหรับเจ้าหน้าที่, secure HttpOnly SameSite cookies และ refresh rotation
- RBAC + data scope, least privilege, ปิดบัญชี/ทบทวนสิทธิ์, rate limit และป้องกัน brute force
- ตรวจ input/output, CSRF/XSS/SQL injection, CORS allowlist, upload allowlist/size scan, content security policy
- เข้ารหัสข้อมูลระหว่างส่งและ at-rest, สำรองแบบเข้ารหัส, audit log แบบ append-only พร้อมการจำกัดผู้เข้าถึง
- กำหนด retention/deletion, consent/notice, ช่องทางใช้สิทธิ์เจ้าของข้อมูล, incident response และบันทึกกิจกรรมประมวลผลก่อนเปิดใช้

## 9. รองรับโหลดและลดคอขวด

API stateless หลัง load balancer; ใช้ DB connection pool ที่จำกัด; index จาก query จริง; pagination ทุก list; cache เฉพาะข้อมูลอ่านบ่อยและกำหนด invalidation; งานหนักผ่าน queue; ตั้ง timeout/retry/backoff/circuit breaker สำหรับระบบภายนอก; แยก read workload เมื่อ metrics ชี้ว่าจำเป็น

ไม่มีระบบใดรับประกัน “ไร้คอขวด” ได้โดยไม่กำหนดโหลดและทดสอบ ต้องระบุ concurrent users, requests/sec, peak pattern, SLA, RPO/RTO, งบประมาณ และข้อมูล retention แล้วทำ load test, profiling, capacity plan และทดสอบ restore ก่อน production

## 10. Roadmap ส่งมอบ

1. **Discovery:** ยืนยันกระบวนงาน 4 ด้าน, อำนาจแต่ละระดับ, รายชื่อพื้นที่, KPI/SLA, PDPA, identity provider, hosting และ OHK contract
2. **UX/UI:** journey, role matrix, wireframe มือถือ/desktop, prototype และทดสอบกับผู้ประกอบการ/เจ้าหน้าที่
3. **MVP:** login, organizations/products, ยื่นคำขอ 4 ด้าน, assignment, timeline, evidence, dashboard และ audit
4. **Pilot:** เลือกพื้นที่/กลุ่มผู้ใช้ร่วมกับ พช., เก็บ usability/performance/security findings, ปรับ workflow
5. **Integration/Rollout:** เปิด OHK connector เมื่อได้รับ API/สิทธิ์, ขยายพื้นที่, ฝึกอบรม, monitoring และ support

## 11. Definition of Done

- ทุกบทบาททำได้เฉพาะขอบเขตที่กำหนด และมี audit สำหรับการเปลี่ยนสถานะ/สิทธิ์
- flow หลักใช้งานได้บนมือถือและ desktop พร้อม error/loading/empty states
- API contract และ data dictionary ผ่านผู้รับผิดชอบ; migration มีแผน rollback
- มี backup/restore runbook, monitoring/alert, incident owner และแผนสนับสนุนผู้ใช้
- ผ่าน security review, privacy review, accessibility/usability review และ load test ตามตัวเลขที่ตกลง

## 12. แหล่งอ้างอิงสำหรับยืนยันก่อนผลิตจริง

- OHK Shop: https://new.ohk-shop.com/ (ต้องขอ API/การเชื่อมต่อจากเจ้าของระบบ)
- OTOP Big Data: https://otop.cdd.go.th/ (ตรวจสอบสิทธิ์และเงื่อนไขข้อมูล)
- OWASP ASVS: https://owasp.org/www-project-application-security-verification-standard/
- ETDA: https://www.etda.or.th/ (แนวทางบริการดิจิทัล/ความมั่นคงปลอดภัยที่เกี่ยวข้อง)
- รายชื่อ 18 อำเภอและจำนวน: [ประวัติหน่วยงาน สำนักงาน พช. จังหวัดกาฬสินธุ์](https://kalasin.cdd.go.th/th/content/page/index/id/16) (หน้าแสดง 18 อำเภอ, 135 ตำบล, 1,584 หมู่บ้าน; ตรวจเมื่อ 2 ธันวาคม 2569). รหัสใน seed เป็นรหัสภายใน starter ยังไม่รับรองว่าเป็นรหัสกรมการปกครอง
