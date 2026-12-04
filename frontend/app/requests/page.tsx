'use client';

import { FormEvent, useEffect, useState } from 'react';
import { API_BASE_URL,
  AreaItem,
  AuthUser,
  OrganizationItem,
  ServiceRequestItem,
  ServiceType,
  createOrganization,
  createServiceRequest,
  fetchAreas,
  getMe,
  getServiceRequest,
  listOrganizations,
  listServiceRequests,
  uploadAttachment,
  logout,
} from '../lib/api';

const SERVICE_LABELS: Record<ServiceType, string> = {
  PRODUCT_DEVELOPMENT: '1. องค์ความรู้และพัฒนาผลิตภัณฑ์',
  STANDARDS: '2. มาตรฐานและการรับรอง',
  FUNDING: '3. สิทธิประโยชน์และแหล่งทุน',
  MARKET_ACCESS: '4. ตลาดและประชาสัมพันธ์',
};

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'ร่าง',
  SUBMITTED: 'ยื่นคำขอแล้ว',
  TRIAGE: 'อยู่ระหว่างคัดกรอง',
  ASSIGNED: 'มอบหมายเจ้าหน้าที่แล้ว',
  IN_PROGRESS: 'กำลังดำเนินการ',
  WAITING_FOR_USER: 'รอข้อมูลเพิ่มเติม',
  COMPLETED: 'ดำเนินการเสร็จสิ้น',
  CLOSED: 'ปิดเคส',
  REJECTED: 'ไม่ผ่านการพิจารณา',
};

export default function RequestsPortalPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [orgs, setOrgs] = useState<OrganizationItem[]>([]);
  const [requests, setRequests] = useState<ServiceRequestItem[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<ServiceRequestItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // New organization form
  const [orgName, setOrgName] = useState('');
  const [contactName, setContactName] = useState('');
  const [otopRegistrationRef, setOtopRegistrationRef] = useState('');
  const [amphoeCode, setAmphoeCode] = useState('4601');
  const [contactPhone, setContactPhone] = useState('');

  // New service request form
  const [organizationId, setOrganizationId] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType>('PRODUCT_DEVELOPMENT');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);

  async function loadPortalData() {
    setLoading(true);
    setError('');
    try {
      const [me, areaList] = await Promise.all([getMe(), fetchAreas()]);
      setUser(me);
      setAreas(areaList);
      if (areaList.length > 0 && !amphoeCode) {
        setAmphoeCode(areaList[0].code);
      }
      if (me) {
        const [orgList, reqList] = await Promise.all([listOrganizations(), listServiceRequests()]);
        setOrgs(orgList);
        setRequests(reqList);
        if (orgList.length > 0 && !organizationId) {
          setOrganizationId(orgList[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortalData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const created = await createOrganization({
        name: orgName,
        amphoeCode,
        contactName: contactName || undefined,
        contactPhone: contactPhone || undefined,
        otopRegistrationRef: otopRegistrationRef || undefined,
      });
      setOrgs((prev) => [created, ...prev]);
      setOrganizationId(created.id);
      setOrgName('');
      setContactName('');
      setOtopRegistrationRef('');
      setContactPhone('');
      setNotice(`ลงทะเบียนกิจการ "${created.name}" เรียบร้อยแล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลงทะเบียนกิจการไม่สำเร็จ');
    }
  }

  async function handleCreateRequest(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
      const created = await createServiceRequest(
        { organizationId, serviceType, subject, description },
        idempotencyKey
      );
      setRequests((prev) => [created, ...prev]);
      setSubject('');
      setDescription('');
      if (evidenceFile) {
        try {
          await uploadAttachment(created.id, evidenceFile);
          setNotice(`ยื่นคำขอ "${created.subject}" และแนบไฟล์หลักฐานแล้ว`);
          setEvidenceFile(null);
        } catch (uploadError) {
          setNotice(`ยื่นคำขอ "${created.subject}" แล้ว แต่แนบไฟล์ไม่สำเร็จ กรุณาติดต่อเจ้าหน้าที่พร้อมแจ้งเลขคำขอ ${created.id}`);
          setError(uploadError instanceof Error ? uploadError.message : 'อัปโหลดไฟล์ไม่สำเร็จ');
          setEvidenceFile(null);
        }
      } else {
        setNotice(`ยื่นคำขอ "${created.subject}" สำเร็จแล้ว`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ยื่นคำขอไม่สำเร็จ');
    }
  }

  async function handleInspectRequest(id: string) {
    setError('');
    try {
      const detail = await getServiceRequest(id);
      setSelectedRequest(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดรายละเอียดคำขอไม่สำเร็จ');
    }
  }

  async function handleLogout() {
    await logout();
    setUser(null);
    setOrgs([]);
    setRequests([]);
    setSelectedRequest(null);
  }

  return (
    <main className="portal-shell">

      <section className="portal-head">
        <p className="eyebrow">SERVICE PORTAL • กาฬสินธุ์</p>
        <h1>ศูนย์ยื่นคำขอรับบริการและติดตามสถานะ</h1>
        <p>ครอบคลุมบริการ 4 ด้าน สำหรับผู้ประกอบการ OTOP ทั้ง 18 อำเภอ</p>
        <div className="portal-actions">
          {user ? <button className="mini-btn" type="button" onClick={handleLogout}>ออกจากระบบ ({user.displayName})</button> : <a className="mini-btn" href="/login">เข้าสู่ระบบ</a>}
        </div>
      </section>

      {loading && <div className="panel">กำลังโหลดข้อมูล...</div>}
      {error && <div className="panel form-error">{error}</div>}
      {notice && <div className="panel form-success">{notice}</div>}

      {!loading && !user && (
        <div className="panel">
          <h2>กรุณาเข้าสู่ระบบก่อนใช้งาน</h2>
          <p>เข้าสู่ระบบเพื่อลงทะเบียนกิจการ ยื่นคำขอรับบริการ และติดตามเส้นทางคำขอของคุณ</p>
          <a className="button primary" href="/login">
            ไปหน้าเข้าสู่ระบบ →
          </a>
        </div>
      )}

      {!loading && user && (
        <div className="portal-grid">
          <div className="portal-col">
            <section className="panel">
              <h2>1. ลงทะเบียนกิจการ / กลุ่มผู้ผลิต</h2>
              <form onSubmit={handleCreateOrg} className="stack-form">
                <label>
                  ชื่อกิจการ / กลุ่ม OTOP
                  <input value={orgName} onChange={(e) => setOrgName(e.target.value)} required minLength={2} />
                </label>
                <label>
                  เลขทะเบียน / เลขผู้ประกอบการ
                  <input value={otopRegistrationRef} onChange={(e) => setOtopRegistrationRef(e.target.value)} required maxLength={120} placeholder="เลขทะเบียนที่ใช้ยืนยันข้อมูล" />
                </label>
                <label>
                  ชื่อผู้ประกอบการตามทะเบียน
                  <input value={contactName} onChange={(e) => setContactName(e.target.value)} required maxLength={120} autoComplete="name" placeholder="ชื่อ-นามสกุลผู้ติดต่อหลัก" />
                </label>
                <label>
                  อำเภอ
                  <select value={amphoeCode} onChange={(e) => setAmphoeCode(e.target.value)}>
                    {(areas.length > 0 ? areas : [{ code: '4601', nameTh: 'เมืองกาฬสินธุ์', provinceCode: '46' }]).map(
                      (area) => (
                        <option key={area.code} value={area.code}>
                          {area.nameTh} ({area.code})
                        </option>
                      )
                    )}
                  </select>
                </label>
                <label>
                  เบอร์ติดต่อ
                  <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="08x-xxx-xxxx" />
                </label>
                <button type="submit" className="button outline">
                  บันทึกกิจการ
                </button>
              </form>
            </section>

            <section className="panel">
              <h2>2. ยื่นคำขอรับบริการ 4 ด้าน</h2>
              {orgs.length === 0 ? (
                <p className="muted">กรุณาลงทะเบียนกิจการด้านบนก่อนยื่นคำขอ</p>
              ) : (
                <form onSubmit={handleCreateRequest} className="stack-form">
                  <label>
                    กิจการที่ขอรับบริการ
                    <select value={organizationId} onChange={(e) => setOrganizationId(e.target.value)} required>
                      {orgs.map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    ด้านบริการ
                    <select value={serviceType} onChange={(e) => setServiceType(e.target.value as ServiceType)}>
                      {(Object.keys(SERVICE_LABELS) as ServiceType[]).map((key) => (
                        <option key={key} value={key}>
                          {SERVICE_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    หัวข้อคำขอ
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} />
                  </label>
                  <label>
                    รายละเอียดความต้องการ
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={4}
                      required
                      minLength={5}
                    />
                  </label>
                  <label>
                    แนบหลักฐาน (PDF/JPG/PNG/WebP ไม่เกิน 10 MB)
                    <input key={evidenceFile?.name || 'empty'} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setEvidenceFile(event.target.files?.[0] || null)} />
                  </label>
                  <button type="submit" className="button primary">
                    ยื่นคำขอรับบริการ →
                  </button>
                </form>
              )}
            </section>
          </div>

          <div className="portal-col">
            <section className="panel">
              <h2>⚐ เส้นทางของฉัน ({requests.length})</h2>
              {requests.length === 0 ? (
                <div className="empty">ยังไม่มีคำขอรับบริการในระบบ</div>
              ) : (
                <ul className="request-list">
                  {requests.map((item) => (
                    <li key={item.id} className="request-item">
                      <div>
                        <span className="status-pill">{STATUS_LABELS[item.status] || item.status}</span>
                        <h3>{item.subject}</h3>
                        <p>{SERVICE_LABELS[item.serviceType]}</p>
                      </div>
                      <button type="button" className="link-btn" onClick={() => handleInspectRequest(item.id)}>
                        ดู Timeline ›
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {selectedRequest && (
              <section className="panel">
                <h2>Timeline: {selectedRequest.subject}</h2>
                <p className="muted">สถานะปัจจุบัน: {STATUS_LABELS[selectedRequest.status] || selectedRequest.status}</p>
                <ol className="timeline">
                  {(selectedRequest.events || []).map((ev) => (
                    <li key={ev.id}>
                      <b>{ev.toStatus ? STATUS_LABELS[ev.toStatus] || ev.toStatus : ev.type}</b>
                      <span>{new Date(ev.createdAt).toLocaleString('th-TH')}</span>
                      {ev.note && <p>{ev.note}</p>}
                    </li>
                  ))}
                </ol>
                {(selectedRequest.attachments || []).length > 0 && (
                  <div className="attachment-list">
                    <h3>ไฟล์หลักฐาน</h3>
                    <ul>
                      {selectedRequest.attachments?.map((file) => (
                        <li key={file.id}>
                          <a href={`${API_BASE_URL}/attachments/${file.id}/content`}>
                            {file.originalName} ({Math.ceil(file.sizeBytes / 1024)} KB) ↓
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
