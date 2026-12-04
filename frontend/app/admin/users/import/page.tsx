'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import ExcelJS from 'exceljs';
import { AreaItem, AuthUser, createBulkOfficerInvitations, fetchAreas, getMe } from '../../../lib/api';

type OfficerRow = { row: number; area: string; name: string; amphoeCode: string; email: string };

function normalize(value: string) { return value.replace(/\s+/g, '').replace(/^อำเภอ/, '').toLocaleLowerCase('th-TH'); }

export default function ImportOfficerInvitationsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null); const [areas, setAreas] = useState<AreaItem[]>([]);
  const [rows, setRows] = useState<OfficerRow[]>([]); const [links, setLinks] = useState<Array<{ email: string; displayName: string; amphoeCode: string; activationToken: string; expiresAt: string }>>([]);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => { Promise.all([getMe(), fetchAreas()]).then(([me, list]) => { setUser(me); setAreas(list); }).catch((cause) => setError(cause instanceof Error ? cause.message : 'โหลดข้อมูลไม่สำเร็จ')); }, []);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    setRows([]); setLinks([]); setError(''); setNotice('');
    try {
      if (!file.name.toLowerCase().endsWith('.xlsx')) throw new Error('รองรับไฟล์ .xlsx เท่านั้น');
      const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets[0]; if (!sheet) throw new Error('ไม่พบแผ่นงาน');
      const areaLookup = new Map(areas.flatMap((area) => [[normalize(area.nameTh), area.code], [normalize(area.code), area.code]]));
      const imported: OfficerRow[] = [];
      for (let rowNo = 1; rowNo <= sheet.rowCount && imported.length < 100; rowNo += 1) {
        const row = sheet.getRow(rowNo);
        // Deliberately read only columns B (district) and C (username); the password column is never accessed.
        const area = String(row.getCell(2).text || '').trim(); const name = String(row.getCell(3).text || '').trim();
        if (!area && !name) continue;
        if (area === name) continue;
        const lowerArea = area.toLowerCase();
        const lowerName = name.toLowerCase();
        if (lowerArea === 'อำเภอ' || lowerArea === 'district' || lowerName.includes('ชื่อผู้ใช้') || lowerName.includes('username')) continue;
        imported.push({ row: rowNo, area, name, amphoeCode: areaLookup.get(normalize(area)) || '', email: '' });
      }
      if (!imported.length) throw new Error('ไม่พบรายชื่อเจ้าหน้าที่ในคอลัมน์อำเภอและชื่อผู้ใช้');
      setRows(imported);
      if (sheet.rowCount > 100) setNotice('อ่านได้สูงสุด 100 รายชื่อ กรุณาแยกไฟล์เป็นหลายรอบ');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'อ่านไฟล์ไม่สำเร็จ'); }
  }

  function updateRow(index: number, patch: Partial<OfficerRow>) { setRows((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item)); }

  async function createInvitations() {
    setBusy(true); setError(''); setNotice('');
    try {
      const invalid = rows.find((row) => !row.name || !row.amphoeCode || !/^\S+@\S+\.\S+$/.test(row.email));
      if (invalid) throw new Error(`กรุณาตรวจชื่อ อำเภอ และอีเมลในแถว ${invalid.row}`);
      const created = await createBulkOfficerInvitations(rows.map(({ email, name, amphoeCode }) => ({ email, displayName: name, amphoeCode })));
      setLinks(created); setNotice(`สร้างลิงก์ตั้งรหัสผ่าน ${created.length} รายการแล้ว`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'สร้างลิงก์ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  if (!user) return <main className="portal-shell"><section className="panel"><h1>ตรวจสอบบัญชีผู้ใช้…</h1></section></main>;
  if (user.role !== 'SYSTEM_ADMIN') return <main className="portal-shell"><section className="panel"><h1>หน้านี้สำหรับ Super Admin</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell"><section className="portal-head"><p className="eyebrow">SUPER ADMIN • STAFF IMPORT</p><h1>นำเข้ารายชื่อเจ้าหน้าที่อำเภอ</h1><p>อ่านเฉพาะคอลัมน์อำเภอและชื่อผู้ใช้ ไม่เปิดอ่านหรือนำเข้ารหัสผ่านจากไฟล์</p></section>
    <section className="panel stack-form"><label>ไฟล์ Excel (.xlsx)<input type="file" accept=".xlsx" onChange={chooseFile} /></label><p className="privacy-note">ระบบจะไม่อ่านคอลัมน์รหัสผ่านจากไฟล์ เจ้าหน้าที่ตั้งรหัสผ่านใหม่เองผ่านลิงก์แบบใช้ครั้งเดียว และลิงก์หมดอายุใน 24 ชั่วโมง</p>
      {rows.length > 0 && <><h2>ตรวจสอบและกรอกอีเมลทางการ ({rows.length})</h2><div className="import-table-wrap"><table className="import-table"><thead><tr><th>แถว</th><th>ชื่อ/บัญชีจากไฟล์</th><th>อำเภอ</th><th>อีเมลสำหรับส่งลิงก์</th></tr></thead><tbody>{rows.map((row, index) => <tr key={row.row}><td>{row.row}</td><td><input value={row.name} onChange={(e) => updateRow(index, { name: e.target.value })} /></td><td><select value={row.amphoeCode} onChange={(e) => updateRow(index, { amphoeCode: e.target.value })}><option value="">ตรวจ/เลือกอำเภอ ({row.area})</option>{areas.map((area) => <option key={area.code} value={area.code}>{area.nameTh}</option>)}</select></td><td><input type="email" required value={row.email} onChange={(e) => updateRow(index, { email: e.target.value })} placeholder="name@agency.go.th" /></td></tr>)}</tbody></table></div><button className="button primary" disabled={busy || rows.length === 0} onClick={createInvitations}>{busy ? 'กำลังสร้าง…' : 'สร้างลิงก์ตั้งรหัสผ่าน'}</button></>}
    </section>
    {error && <p className="panel form-error" role="alert">{error}</p>}{notice && <p className="panel form-success" role="status">{notice}</p>}
    {links.length > 0 && <section className="panel"><h2>ลิงก์ตั้งรหัสผ่าน (แสดงครั้งนี้ครั้งเดียว)</h2><p>ส่งลิงก์แต่ละรายการให้เจ้าหน้าที่ผ่านช่องทางทางการที่ปลอดภัย</p>{links.map((item) => <article className="invite-link-box" key={item.email}><b>{item.displayName} · {areas.find((area) => area.code === item.amphoeCode)?.nameTh} · {item.email}</b><textarea readOnly rows={2} value={`${window.location.origin}/invite/${item.activationToken}`} /><small>หมดอายุ {new Date(item.expiresAt).toLocaleString('th-TH')}</small></article>)}</section>}
  </main>;
}
