# OTOP OSS — คู่มือนำขึ้นระบบทดสอบออนไลน์

คู่มือนี้แยกสภาพแวดล้อมทดสอบออกจากระบบจริง ใช้ข้อมูลจำลอง และคง OHK Shop ไว้ในโหมด `LINK_ONLY` จนกว่าจะได้รับ API contract และสิทธิ์จากเจ้าของระบบ

## รูปแบบบริการที่แนะนำ

วางบริการทั้งหมดใน region เดียวกันบนผู้ให้บริการที่มี managed PostgreSQL, Web Service และ Background Worker เช่น Render เพื่อให้ API กับ Worker ใช้ PostgreSQL ภายในเครือข่ายเดียวกัน ไม่ต้องเปิดฐานข้อมูลสู่สาธารณะ [Web Services](https://render.com/docs/web-services) · [Background Workers](https://render.com/docs/background-workers) · [Private Network](https://render.com/docs/private-network)

- Frontend: Next.js Web Service จากโฟลเดอร์ `frontend`
- Backend: Express Web Service จากโฟลเดอร์ `backend`
- Worker: Background Worker จากโฟลเดอร์ `backend`
- Database: managed PostgreSQL สำหรับ staging โดยเฉพาะ
- ไฟล์แนบ: persistent disk ที่ผูกกับ API instance เดียว หรือ object storage ที่องค์กรอนุมัติ

## ขั้นตอน

1. **เตรียม Git repository ส่วนตัว**
   - โฟลเดอร์นี้ยังไม่มี Git remote ให้สร้าง private repository แล้ว push โค้ด
   - ตรวจว่า `.env`, `node_modules`, `.next`, `backend/storage` และข้อมูลจริงไม่ถูก commit
   - แยก branch `staging` ออกจาก branch ที่จะใช้ production

2. **สร้างฐานข้อมูล staging**
   - สร้าง PostgreSQL database ใหม่ และคัดลอก internal connection URL
   - อย่าใช้ฐานข้อมูล ERP หรือ production ร่วมกัน
   - สร้างบริการ API และ Worker ใน region เดียวกับ database

3. **ตั้งค่า Backend Web Service**
   - Root directory: `backend`
   - Build command: `npm ci && npm run db:generate`
   - Start command: `npm start`
   - Health check: `/health`
   - Environment: `NODE_ENV=production`, `DATABASE_URL=<internal staging URL>`, `JWT_SECRET=<secret สุ่มใหม่อย่างน้อย 32 ตัวอักษร>`, `APP_ORIGIN=<URL หน้าเว็บ staging>`, `OHK_CONTRACT_APPROVED=false`, `OBJECT_STORAGE_DIR=/var/data/otop-uploads`
   - เพิ่ม persistent disk ที่ mount `/var/data` เมื่อจะทดสอบอัปโหลดไฟล์; รัน API เพียง 1 instance ในช่วง pilot นี้

4. **รัน migration และข้อมูลตั้งต้น**
   - ก่อนเปิดให้ผู้ทดสอบเข้า ให้รันใน backend service shell: `npm run db:deploy` แล้ว `npm run db:seed`
   - สร้างบัญชีผู้ดูแลระบบครั้งแรกด้วย environment ชั่วคราว `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (อย่างน้อย 12 ตัวอักษร) และเลือกได้ `BOOTSTRAP_ADMIN_NAME`; รัน `npm run db:bootstrap-admin` หนึ่งครั้ง แล้วลบค่า bootstrap password ออกจาก environment ทันที
   - bootstrap จะยกเลิกหากมี SYSTEM_ADMIN ใช้งานอยู่แล้ว หรืออีเมลถูกใช้แล้ว
   - บัญชีทดสอบแบบชั่วคราว (ไม่สร้าง SYSTEM_ADMIN): หลังเข้าสู่ระบบ Railway Console แล้วตั้ง `TEST_USERS_SEED_SECRET` และ `TEST_USERS_SEED_SECRET_CONFIRM` เป็นค่าเดียวกันที่สุ่มใหม่อย่างน้อย 32 ตัวอักษร และ `TEST_USERS_LOGIN_URL` เป็น URL ของระบบที่ทดสอบ จากนั้นรัน `npm run db:seed-test-users` เพียงครั้งเดียว เก็บผลลัพธ์รหัสผ่านไว้ในที่ปลอดภัย แล้วลบตัวแปร secret ทั้งสองทันที สคริปต์สร้าง ENTREPRENEUR, AMPHOE_OFFICER (4601), PROVINCE_OFFICER, CENTRAL_OFFICER และ CONTENT_EDITOR โดยใช้อีเมล example.com; ไม่สร้าง SYSTEM_ADMIN และจะหยุดหากไม่มี SYSTEM_ADMIN ที่ใช้งานอยู่

5. **ตั้งค่า Background Worker**
   - Root directory: `backend`
   - Build command: `npm ci && npm run db:generate`
   - Start command: `npm run worker`
   - ใช้ `DATABASE_URL` เดียวกับ API และ database staging เดียวกัน

6. **ตั้งค่า Frontend Web Service**
   - Root directory: `frontend`
   - Build command: `npm ci && npm run build`
   - Start command: `npm start`
   - Environment ตอน build: `NEXT_PUBLIC_API_BASE_URL=<URL API staging>/api/v1`
   - เพิ่ม URL หน้าเว็บแบบเต็มลง `APP_ORIGIN` ฝั่ง API ให้ตรงทุกตัวอักษร
   - สำหรับ cookie `SameSite=Lax` ให้ใช้ custom subdomains ที่อยู่ใต้โดเมนเดียวกัน เช่น `app-staging.example.org` และ `api-staging.example.org`; หรือวาง API หลัง same-origin reverse proxy แล้วทดสอบ login ใน browser ก่อนเริ่ม pilot

7. **ตรวจระบบก่อนส่ง URL ให้ทีมทดลอง**
   - เปิด `/health` และ `/ready` ของ API; ต้องแสดงฐานข้อมูลพร้อมใช้งาน
   - Login ด้วยบัญชี bootstrap แล้วทดสอบออกจากระบบ/ต่อ session
   - ทดสอบผู้ประกอบการลงทะเบียนกิจการ ส่งคำขอ ติดตามสถานะ และแนบ/ดาวน์โหลดไฟล์ตัวอย่าง
   - ทดสอบสิทธิ์เจ้าหน้าที่อำเภอและขอบเขต RAG ด้วยบัญชีจำลองต่างอำเภอ
   - ส่งเอกสาร RAG ในหน้า `/admin/knowledge`; ตรวจว่าเอกสาร `PENDING` ยังไม่ถูกใช้ค้น จนกว่าผู้มีสิทธิ์อนุมัติ
   - ตรวจลิงก์ OHK ว่าเปิดโดเมนที่อนุญาตและยังไม่มีการสั่งซื้อ/ซิงก์จริง
   - หลัง deploy flow ขอใช้บริการ ให้รัน `npm run db:deploy` ใน Backend service ก่อนเปิด `/service-start`; ทดสอบสมาชิกด้วยเลขทะเบียนและชื่อ `contactName` ที่มีในกิจการ ส่วนบุคคลทั่วไปเลือกอำเภอและกรอกชื่อ/เบอร์ (ไม่มี OTP) แล้วส่งข้อความ ทดสอบ reload เพื่อดูประวัติเดิมในเบราว์เซอร์เดียวกัน
   - ตรวจฟังก์ชัน “ของดีกาฬสินธุ์”: Admin อำเภอเห็นและจัดการได้เฉพาะกิจการในอำเภอของตน, SYSTEM_ADMIN ดูแลได้ทุกอำเภอ, เผยแพร่เฉพาะรายการที่เลือก และลองกดสไลด์/ปุ่ม “เยี่ยมชม” บนมือถือ

## ข้อจำกัดของ pilot

- คิวงานถาวรอยู่ใน PostgreSQL แต่ handler ส่งอีเมล/LINE และการซิงก์ OHK ยังเป็น adapter placeholder จึงยังไม่ส่งการแจ้งเตือนจริง
- RAG ใช้การค้นข้อความใน PostgreSQL และเอกสารที่อนุมัติ ยังไม่มี embeddings/vector search
- ไฟล์แนบตรวจชนิดจากลายเซ็นไฟล์และจำกัดขนาด แต่ยังไม่มี malware scanner; ใช้เฉพาะไฟล์ทดสอบจนกว่าจะเพิ่มตัวสแกน
- local disk ต้องมี persistent storage; อย่าเพิ่ม API หลาย instance จนกว่าจะย้ายไฟล์ไป object storage ที่แชร์ร่วมกัน
- ยังไม่ได้ตั้ง SSO/OIDC, MFA, อีเมล/LINE, OHK API credentials หรือระบบสำรอง/กู้คืนบนผู้ให้บริการ

## Back Office รุ่นเริ่มต้น

- Backend ใน `backend/railway.toml` รัน `npm run db:deploy` ก่อนเริ่มบริการ เพื่อใช้ migration ของระบบเชิญผู้ใช้ ประวัติการนำเข้า และรายงานบริการ
- Super Admin เชิญเจ้าหน้าที่หรือออกลิงก์ตั้งรหัสผ่านใหม่จาก `/admin/users`; token เก็บเป็น hash ในฐานข้อมูล ใช้ครั้งเดียวและหมดอายุใน 24 ชั่วโมง
- ขณะนี้ยังไม่ผูกผู้ให้บริการอีเมล ลิงก์เชิญจึงแสดงครั้งเดียวให้ผู้ดูแลส่งต่อผ่านช่องทางที่ปลอดภัย รายชื่อเจ้าหน้าที่เดิมต้องมีอีเมลก่อนสร้างคำเชิญ และไม่ให้นำคอลัมน์รหัสผ่านเดิมมาใช้
- นำเข้าผู้ประกอบการจาก CSV ที่บันทึกจาก Excel ได้ที่ `/admin/import`; ระบบตรวจซ้ำและพื้นที่ก่อนแสดงปุ่มยืนยัน
- รายงานประวัติผู้ใช้บริการและแบบฟอร์มผลบริการอยู่ที่ `/admin/reports`; Admin อำเภอถูกจำกัดตามอำเภอที่ผูกกับบัญชี
- แหล่งความรู้ดึงร่างได้เฉพาะ HTTPS บนโดเมน `cdd.go.th`; ต้องตรวจและอนุมัติเอกสารก่อนระบบจะนำไปค้นตอบ
