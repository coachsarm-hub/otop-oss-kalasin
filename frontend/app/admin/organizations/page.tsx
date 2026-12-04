'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AreaItem, AuthUser, createOrganization, fetchAreas, getMe, listOrganizations, OrganizationItem, updateOrganization } from '../../lib/api';

const staffRoles = ['SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'];
const empty = { name: '', amphoeCode: '', otopRegistrationRef: '', contactName: '', contactPhone: '' };

export default function OrganizationsAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [items, setItems] = useState<OrganizationItem[]>([]);
  const [form, setForm] = useState(empty);
  const [selected, setSelected] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  async function load(query = '') { const [me, list, areaList] = await Promise.all([getMe(), listOrganizations(query), fetchAreas()]); setUser(me); setItems(list); setAreas(areaList); }
  useEffect(() => { load().catch((cause) => setError(cause instanceof Error ? cause.message : 'โหลดข้อมูลไม่สำเร็จ')); }, []);

  function edit(item: OrganizationItem) {
    setSelected(item.id); setForm({ name: item.name, amphoeCode: item.amphoeCode, otopRegistrationRef: item.otopRegistrationRef || '', contactName: item.contactName || '', contactPhone: item.contactPhone || '' }); setError(''); setNotice('');
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!user) return; setBusy(true); setError(''); setNotice('');
    try {
      const payload = { ...form, amphoeCode: user.role === 'AMPHOE_OFFICER' ? user.amphoeCode || '' : form.amphoeCode, contactName: form.contactName || undefined, contactPhone: form.contactPhone || undefined, otopRegistrationRef: form.otopRegistrationRef || undefined };
      if (selected) await updateOrganization(selected, payload); else await createOrganization(payload);
      setNotice(selected ? 'ปรับปรุงข้อมูลกิจการแล้ว' : 'เพิ่มข้อมูลกิจการแล้ว'); setForm(empty); setSelected(''); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกข้อมูลไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  if (!user) return <main className="portal-shell"><section className="panel"><h1>เข้าสู่ระบบเพื่อจัดการข้อมูล</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (!staffRoles.includes(user.role)) return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  const visible = items.filter((item) => `${item.name} ${item.otopRegistrationRef || ''} ${item.amphoe?.nameTh || item.amphoeCode}`.toLocaleLowerCase('th-TH').includes(search.toLocaleLowerCase('th-TH')));
  const amphoeChoices = user.role === 'AMPHOE_OFFICER' ? areas.filter((area) => area.code === user.amphoeCode) : areas;

  return <main className="portal-shell">
    <section className="portal-head"><p className="eyebrow">ADMIN • ORGANIZATION DATA</p><h1>ผู้ประกอบการและกิจการ</h1><p>{user.role === 'AMPHOE_OFFICER' ? 'จัดการข้อมูลได้เฉพาะอำเภอที่รับผิดชอบ' : 'จัดการข้อมูลกิจการในพื้นที่จังหวัดกาฬสินธุ์'}</p></section>
    {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="form-success" role="status">{notice}</p>}
    <div className="portal-grid organization-admin-grid">
      <section className="panel"><h2>{selected ? 'แก้ไขข้อมูลกิจการ' : 'เพิ่มกิจการ'}</h2><form className="stack-form" onSubmit={save}>
        <label>ชื่อกลุ่ม/องค์กร/กิจการ<input required minLength={2} maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>เลขผู้ประกอบการ<input maxLength={120} value={form.otopRegistrationRef} onChange={(e) => setForm({ ...form, otopRegistrationRef: e.target.value })} /></label>
        <label>อำเภอ<select required value={form.amphoeCode || (user.role === 'AMPHOE_OFFICER' ? user.amphoeCode || '' : '')} disabled={user.role === 'AMPHOE_OFFICER'} onChange={(e) => setForm({ ...form, amphoeCode: e.target.value })}><option value="">เลือกอำเภอ</option>{amphoeChoices.map((area) => <option key={area.code} value={area.code}>{area.nameTh}</option>)}</select></label>
        <label>ผู้ติดต่อ/ประธานกลุ่ม<input maxLength={120} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} /></label>
        <label>เบอร์โทรศัพท์<input maxLength={40} value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} /></label>
        <div className="action-row"><button className="button primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : selected ? 'บันทึกการแก้ไข' : 'เพิ่มกิจการ'}</button>{selected && <button type="button" className="button outline" onClick={() => { setSelected(''); setForm(empty); }}>ยกเลิก</button>}</div>
      </form></section>
      <section className="panel"><h2>รายการกิจการ ({visible.length})</h2><div className="org-search-row"><input className="org-search" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void load(search); }} placeholder="ค้นชื่อกิจการ" /><button className="button outline" onClick={() => load(search)}>ค้นหา</button></div><ul className="request-list">{visible.map((item) => <li className="request-item" key={item.id}><div><h3>{item.name}</h3><p>{item.otopRegistrationRef || 'ไม่มีเลขทะเบียน'} · {item.amphoe?.nameTh || item.amphoeCode}</p></div><button className="mini-btn" onClick={() => edit(item)}>แก้ไข</button></li>)}</ul>{items.length === 100 && <small className="muted">แสดงไม่เกิน 100 รายการ กรุณาระบุคำค้นให้เฉพาะเจาะจงขึ้น</small>}</section>
    </div>
  </main>;
}
