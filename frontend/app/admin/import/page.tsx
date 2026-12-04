'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  applyOrganizationImport, AreaItem, AuthUser, getMe, OrganizationImportPreview,
  previewOrganizationImport, fetchAreas,
} from '../../lib/api';

const allowedRoles = ['SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'];

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell.trim()); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; cell = '';
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function normalizeHeader(value: string): string {
  return value.replace(/\s+/g, '').replace(/[()（）]/g, '').toLocaleLowerCase('th-TH');
}

function makeRows(csv: string, areas: AreaItem[]) {
  const table = parseCsv(csv);
  if (table.length < 2) throw new Error('ไฟล์ต้องมีแถวหัวคอลัมน์และข้อมูลอย่างน้อยหนึ่งรายการ');
  const headers = table[0].map(normalizeHeader);
  const column = (...names: string[]) => headers.findIndex((header) => names.map(normalizeHeader).includes(header));
  const indexes = {
    registration: column('เลขผู้ประกอบการ', 'เลขทะเบียน / เลขผู้ประกอบการ', 'otopRegistrationRef'),
    name: column('ชื่อกลุ่ม/องค์กร/กิจการ', 'ชื่อกลุ่ม', 'ชื่อกิจการ', 'name'),
    amphoe: column('อำเภอ/เขต', 'อำเภอ', 'amphoe', 'amphoeCode'),
    contact: column('ชื่อประธานกลุ่ม/เจ้าของกิจการ', 'ชื่อผู้ประกอบการ', 'contactName'),
    phone: column('เบอร์โทรศัพท์ที่ติดต่อสะดวก', 'เบอร์โทรศัพท์', 'contactPhone'),
  };
  const missing = Object.entries(indexes).filter(([key, index]) => index < 0 && !['contact', 'phone'].includes(key)).map(([key]) => key);
  if (missing.length) throw new Error('หัวคอลัมน์ไม่ครบ กรุณาตรวจให้มีเลขผู้ประกอบการ ชื่อกิจการ และอำเภอ');
  const areaMap = new Map(areas.flatMap((area) => [
    [normalizeHeader(area.nameTh), area.code] as const,
    [normalizeHeader(`อำเภอ${area.nameTh}`), area.code] as const,
    [normalizeHeader(area.code), area.code] as const,
  ]));
  return table.slice(1).map((cells, index) => {
    const areaValue = cells[indexes.amphoe] || '';
    const amphoeCode = areaMap.get(normalizeHeader(areaValue));
    return {
      sourceRow: index + 2,
      name: cells[indexes.name] || '',
      amphoeCode: amphoeCode || areaValue,
      otopRegistrationRef: cells[indexes.registration] || '',
      contactName: indexes.contact >= 0 ? (cells[indexes.contact] || '') : '',
      contactPhone: indexes.phone >= 0 ? (cells[indexes.phone] || '') : '',
    };
  }).filter((row) => Object.values(row).some(Boolean));
}

export default function OrganizationImportPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [filename, setFilename] = useState('');
  const [rows, setRows] = useState<unknown[]>([]);
  const [preview, setPreview] = useState<OrganizationImportPreview | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([getMe(), fetchAreas()]).then(([me, list]) => { setUser(me); setAreas(list); });
  }, []);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(''); setNotice(''); setPreview(null); setRows([]); setFilename(file.name);
    try {
      if (!file.name.toLocaleLowerCase().endsWith('.csv')) throw new Error('ระยะแรกให้นำเข้าไฟล์ CSV UTF-8 ที่บันทึกจาก Excel');
      const parsedRows = makeRows(await file.text(), areas);
      if (parsedRows.length > 1000) throw new Error('นำเข้าได้ไม่เกิน 1,000 รายการต่อรอบ');
      if (parsedRows.length === 0) throw new Error('ไม่พบแถวข้อมูลในไฟล์');
      setRows(parsedRows);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'อ่านไฟล์ไม่ได้'); }
  }

  async function handlePreview() {
    setBusy(true); setError(''); setNotice('');
    try { setPreview(await previewOrganizationImport(filename, rows)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'ตรวจข้อมูลไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function handleApply() {
    if (!preview?.canApply) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await applyOrganizationImport(filename, rows);
      setNotice(`นำเข้าสำเร็จ: เพิ่ม ${result.createdCount} รายการ · ปรับปรุง ${result.updatedCount} รายการ`);
      setRows([]); setPreview(null); setFilename('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกข้อมูลไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  if (!user) return <main className="portal-shell"><section className="panel"><h1>เข้าสู่ระบบเพื่อจัดการข้อมูล</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (!allowedRoles.includes(user.role)) return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell">
    <section className="portal-head"><p className="eyebrow">ADMIN • DATA MANAGEMENT</p><h1>นำเข้าข้อมูลผู้ประกอบการ</h1><p>ตรวจข้อมูลและขอบเขตอำเภอก่อนบันทึกทุกครั้ง</p></section>
    <section className="panel import-panel">
      <h2>เลือกไฟล์ CSV จาก Excel</h2>
      <p>ใช้คอลัมน์ เลขผู้ประกอบการ, ชื่อกลุ่ม/องค์กร/กิจการ และอำเภอ/เขต ส่วนชื่อผู้ติดต่อและเบอร์โทรเป็นข้อมูลเสริม</p>
      <p className="privacy-note">ไฟล์รายชื่อเจ้าหน้าที่ที่มีรหัสผ่านไม่ควรนำเข้าโดยตรง ให้แยกไฟล์และเปลี่ยนรหัสผ่านเดิมก่อนจัดทำบัญชีเจ้าหน้าที่</p>
      <label className="stack-form">ไฟล์ข้อมูล<input type="file" accept=".csv,text/csv" onChange={chooseFile} /></label>
      {filename && <p>ไฟล์: <strong>{filename}</strong> · {rows.length.toLocaleString()} แถว</p>}
      <div className="action-row"><button className="button outline" type="button" disabled={!rows.length || busy} onClick={handlePreview}>{busy ? 'กำลังตรวจ…' : 'ตรวจตัวอย่างและข้อมูลซ้ำ'}</button></div>
    </section>
    {error && <div className="panel form-error" role="alert">{error}</div>}{notice && <div className="panel form-success" role="status">{notice}</div>}
    {preview && <section className="panel import-preview">
      <div className="admin-header"><div><h2>ผลตรวจไฟล์</h2><p>เพิ่มได้ {preview.counts.CREATE || 0} · ปรับปรุงได้ {preview.counts.UPDATE || 0} · ต้องแก้/ตรวจสอบ {preview.rows.filter((row) => !['CREATE', 'UPDATE'].includes(row.status)).length}</p></div>
        <button className="button primary" disabled={busy || !preview.canApply} onClick={handleApply}>{busy ? 'กำลังบันทึก…' : 'ยืนยันนำเข้าข้อมูล'}</button></div>
      <div className="import-table-wrap"><table className="import-table"><thead><tr><th>แถว</th><th>สถานะ</th><th>เลขผู้ประกอบการ</th><th>ชื่อกิจการ</th><th>อำเภอ</th><th>รายละเอียด</th></tr></thead><tbody>
        {preview.rows.map((row) => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.status}</td><td>{row.data?.otopRegistrationRef || '—'}</td><td>{row.data?.name || '—'}{row.existingName && row.existingName !== row.data?.name ? <small>เดิม: {row.existingName}</small> : null}</td><td>{areas.find((area) => area.code === row.data?.amphoeCode)?.nameTh || row.data?.amphoeCode || '—'}</td><td>{row.issues?.join(' / ') || (row.status === 'UPDATE' ? 'พบเลขทะเบียนเดิม จะปรับปรุงรายการ' : 'พร้อมเพิ่มรายการ')}</td></tr>)}
      </tbody></table></div>
    </section>}
  </main>;
}
