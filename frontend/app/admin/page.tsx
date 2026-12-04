'use client';

import { useEffect, useState } from 'react';
import {
  AuthUser,
  DashboardSummary,
  OhkStatus,
  RequestStatus,
  ServiceRequestItem,
  fetchOhkStatus,
  getDashboardSummary,
  getMe,
  listServiceRequests,
  logout,
  updateServiceRequest,
} from '../lib/api';

const modules = [
  ['01', 'ภาพรวมระบบ', 'สถานะคำขอและตัวชี้วัด'],
  ['02', 'คำขอรับบริการ', 'คัดกรอง มอบหมาย ติดตามงาน'],
  ['03', 'ผู้ประกอบการและสินค้า', 'จัดการข้อมูลกิจการและผลิตภัณฑ์'],
  ['04', 'จัดการหน้า Landing Page', 'แก้ไขเนื้อหา ภาพ ปุ่ม และเผยแพร่'],
  ['05', 'คลังความรู้ RAG', 'นำเข้า ตรวจทาน และกำหนดสิทธิ์เอกสาร'],
  ['06', 'เชื่อมต่อ OHK Shop', 'สถานะการเชื่อมและรายการลิงก์สินค้า'],
  ['07', 'ผู้ใช้และสิทธิ์', 'กำหนดบทบาทและขอบเขตพื้นที่'],
  ['08', 'บันทึกตรวจสอบ', 'ประวัติการเข้าถึงและเปลี่ยนแปลง'],
  ['09', 'นำเข้าข้อมูลกิจการ', 'ตรวจข้อมูลซ้ำและขอบเขตก่อนบันทึก'],
  ['10', 'รายงานผู้ใช้บริการ', 'ดูประวัติ บันทึกผล และส่งออกรายงาน'],
];

const NEXT_STATUS_BY_CURRENT: Partial<Record<RequestStatus, RequestStatus[]>> = {
  SUBMITTED: ['TRIAGE', 'REJECTED'],
  TRIAGE: ['WAITING_FOR_USER', 'REJECTED'],
  ASSIGNED: ['IN_PROGRESS', 'WAITING_FOR_USER'],
  IN_PROGRESS: ['WAITING_FOR_USER', 'COMPLETED'],
  WAITING_FOR_USER: ['IN_PROGRESS', 'COMPLETED'],
  COMPLETED: ['CLOSED'],
};

export default function AdminHome() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ohkStatus, setOhkStatus] = useState<OhkStatus | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [requests, setRequests] = useState<ServiceRequestItem[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function loadAdminData() {
    const [me, ohk] = await Promise.all([getMe(), fetchOhkStatus()]);
    setUser(me);
    setOhkStatus(ohk);
    if (me && ['AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'SYSTEM_ADMIN'].includes(me.role)) {
      try {
        const [dash, reqs] = await Promise.all([getDashboardSummary(), listServiceRequests()]);
        setSummary(dash);
        setRequests(reqs);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลคำขอได้');
      }
    }
  }

  useEffect(() => {
    loadAdminData();
  }, []);

  async function handleTransition(requestId: string, status: RequestStatus) {
    setError('');
    setNotice('');
    try {
      const updated = await updateServiceRequest(requestId, { status, note: `ปรับสถานะเป็น ${status} จาก Admin Console` });
      setRequests((prev) => prev.map((r) => (r.id === requestId ? { ...r, status: updated.status } : r)));
      setNotice(`อัปเดตสถานะคำขอเป็น ${status} แล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถอัปเดตสถานะได้');
    }
  }

  async function handleLogout() {
    await logout();
    setUser(null);
    setSummary(null);
    setRequests([]);
  }

  return (
    <main className="admin-shell">
      <aside className="admin-side">
        <a className="brand" href="/" aria-label="OTOP กาฬสินธุ์ วิถีศิลป์ไทย หน้าแรก"><img className="brand-logo" src="/images/otop-kalasin-logo.png" alt="OTOP กาฬสินธุ์ วิถีศิลป์ไทย One Stop Service" /></a>
        <p>ADMIN CONSOLE</p>
        <a className="active" href="/admin">
          ภาพรวม
        </a>
        <a href="#requests">คำขอรับบริการ</a>
        {user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'].includes(user.role) && <a href="/admin/organizations">จัดการผู้ประกอบการ</a>}
        {user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'].includes(user.role) && <a href="/admin/reports">รายงานผู้ใช้บริการ</a>}
        <a href="/admin/landing">Landing Page</a>
        <a href="/admin/knowledge">คลังความรู้ RAG</a>
        {user?.role === 'SYSTEM_ADMIN' && <a href="/admin/users">บัญชีและคำเชิญเจ้าหน้าที่</a>}
        {user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'].includes(user.role) && <a href="/admin/import">นำเข้าข้อมูลกิจการ</a>}
        {user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER'].includes(user.role) && <a href="/admin/good-kalasin">ของดีกาฬสินธุ์ • สินค้าแนะนำ</a>}
        <a href="#ohk">OHK Shop</a>
        <a href="/requests">พอร์ทัลผู้ประกอบการ</a>
        <div className="side-note">
          {user ? (
            <>
              เข้าสู่ระบบ: {user.displayName}
              <br />
              สิทธิ์: {user.role}
              <br />
              <button type="button" className="link-btn light" onClick={handleLogout}>
                ออกจากระบบ
              </button>
            </>
          ) : (
            <>
              โหมดตัวอย่าง
              <br />
              <a href="/login" style={{ color: '#fff' }}>
                เข้าสู่ระบบเจ้าหน้าที่ →
              </a>
            </>
          )}
        </div>
      </aside>
      <section className="admin-main">
        <header className="admin-header">
          <div>
            <p className="eyebrow">ศูนย์ควบคุมระบบ</p>
            <h1>Admin Panel</h1>
            <p>จัดการบริการ เนื้อหา ผู้ใช้ และการเชื่อมต่อของ OTOP OSS</p>
          </div>
          {user ? (
            <span className="demo-badge">เข้าสู่ระบบแล้ว • {user.role}</span>
          ) : (
            <a className="demo-badge" href="/login" style={{ textDecoration: 'none' }}>
              ยังไม่ได้เข้าสู่ระบบ • คลิกเพื่อ Login
            </a>
          )}
        </header>

        {user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER'].includes(user.role) && (
          <div className="portal-actions"><a className="mini-btn" href="/admin/good-kalasin">จัดการของดีกาฬสินธุ์และสินค้าแนะนำ →</a></div>
        )}

        {!user && (
          <div className="notice">
            <b>การควบคุมสิทธิ์</b>
            <span>
              เข้าสู่ระบบด้วยบัญชีเจ้าหน้าที่เพื่อดูสถิติคำขอและจัดการเคสตามขอบเขตอำเภอ/จังหวัด (<a href="/login">เข้าสู่ระบบ</a>)
            </span>
          </div>
        )}

        {error && <p className="form-error">{error}</p>}
        {notice && <p className="form-success">{notice}</p>}

        {summary && (
          <div className="summary-strip">
            <div>
              <small>กิจการในขอบเขต</small>
              <strong>{summary.organizationCount}</strong>
            </div>
            <div>
              <small>คำขอทั้งหมด</small>
              <strong>{summary.totalRequests}</strong>
            </div>
            <div>
              <small>รอดำเนินการ (SUBMITTED/TRIAGE)</small>
              <strong>{(summary.byStatus.SUBMITTED || 0) + (summary.byStatus.TRIAGE || 0)}</strong>
            </div>
            <div>
              <small>เสร็จสิ้น (COMPLETED/CLOSED)</small>
              <strong>{(summary.byStatus.COMPLETED || 0) + (summary.byStatus.CLOSED || 0)}</strong>
            </div>
          </div>
        )}

        <div className="admin-grid">
          {modules.map(([number, title, desc]) => (
            <article key={number}>
              <span>{number}</span>
              <h2>{title}</h2>
              <p>{desc}</p>
              {user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'].includes(user.role) && number === '09'
                ? <a href="/admin/import"><b>เปิดนำเข้าข้อมูล　›</b></a>
                : user?.role === 'SYSTEM_ADMIN' && number === '04'
                  ? <a href="/admin/settings"><b>เปิดจัดการเนื้อหาและตั้งค่า　›</b></a>
                  : user?.role === 'SYSTEM_ADMIN' && number === '07'
                    ? <a href="/admin/users"><b>เปิดบัญชีและคำเชิญ　›</b></a>
                    : user && ['SYSTEM_ADMIN', 'AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'].includes(user.role) && number === '10'
                  ? <a href="/admin/reports"><b>เปิดรายงาน　›</b></a>
                  : <b>ตั้งค่าโมดูล　›</b>}
            </article>
          ))}
        </div>

        {requests.length > 0 && (
          <section className="admin-note" id="requests">
            <h2>รายการคำขอรับบริการในความรับผิดชอบ ({requests.length})</h2>
            <ul className="request-list">
              {requests.map((req) => {
                const nextOptions = NEXT_STATUS_BY_CURRENT[req.status] || [];
                return (
                  <li key={req.id} className="request-item">
                    <div>
                      <span className="status-pill">{req.status}</span>
                      <h3>{req.subject}</h3>
                      <p>{req.organization?.name || req.organizationId}</p>
                    </div>
                    <div className="action-row">
                      {nextOptions.map((nextSt) => (
                        <button key={nextSt} type="button" className="mini-btn" onClick={() => handleTransition(req.id, nextSt)}>
                          → {nextSt}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section className="admin-note" id="ohk">
          <h2>สถานะการเชื่อมต่อภายนอก</h2>
          <p>
            <i /> OHK Shop ({ohkStatus ? ohkStatus.mode : 'OFFLINE_FALLBACK'}):{' '}
            {ohkStatus
              ? ohkStatus.reason
              : 'ลิงก์ร้านค้าเท่านั้น จนกว่าเจ้าของระบบจะให้เอกสาร API และสิทธิ์อย่างเป็นทางการ'}
          </p>
          <p id="rag">
            <i /> RAG: ค้นจากเอกสารที่ได้รับอนุมัติ พร้อมตัวกรองขอบเขตข้อมูลตามสิทธิ์เจ้าหน้าที่
          </p>
          <p>
            <a href="/admin/landing">จัดการ Landing Page →</a>　<a href="/admin/knowledge">จัดการคลังความรู้ →</a>
          </p>
        </section>
      </section>
    </main>
  );
}
