'use client';

import { FormEvent, Fragment, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import ExcelJS from 'exceljs';
import { AdminServiceSession, AdminSettings, AuthUser, createServiceReport, getAdminServiceForms, getMe, listAdminServiceSessions, listAdminSessionMessages, ServiceChatMessage, ServiceType } from '../../lib/api';

const staffRoles = ['SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER', 'AMPHOE_OFFICER'];
const flags = [
  ['ADVICE', 'ให้คำแนะนำทั่วไป'], ['PRODUCT_REVIEW', 'ให้คำปรึกษาพัฒนาผลิตภัณฑ์'],
  ['STANDARD_REVIEW', 'ให้คำปรึกษามาตรฐานสินค้า'], ['FUNDING_GUIDANCE', 'ให้ข้อมูลแหล่งทุน'],
  ['MARKET_GUIDANCE', 'ให้ข้อมูลการตลาด'], ['DOCUMENT_CHECK', 'ตรวจเอกสาร'],
  ['REFERRED_TO_AGENCY', 'ประสาน/ส่งต่อหน่วยงาน'], ['FOLLOW_UP', 'นัดติดตามผล'],
];
const serviceNames: Record<string, string> = { PRODUCT_DEVELOPMENT: 'พัฒนาผลิตภัณฑ์', STANDARDS: 'มาตรฐานสินค้า', FUNDING: 'แหล่งทุน', MARKET_ACCESS: 'ตลาดและประชาสัมพันธ์' };
const outcomeNames: Record<string, string> = { SERVED: 'ให้บริการแล้ว', FOLLOW_UP: 'นัดติดตาม', REFERRED: 'ส่งต่อหน่วยงาน', PENDING: 'รอดำเนินการ' };

function safeCell(value: unknown): string {
  const text = String(value ?? '').replace(/[\r\n]+/g, ' ');
  return /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
}
function csvQuote(value: unknown): string { return `"${safeCell(value).replace(/"/g, '""')}"`; }
function downloadBlob(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); URL.revokeObjectURL(url);
}

export default function ServiceReportsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessions, setSessions] = useState<AdminServiceSession[]>([]);
  const [serviceForms, setServiceForms] = useState<AdminSettings['forms']>([]);
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType | ''>('');
  const [active, setActive] = useState(''); const [outcome, setOutcome] = useState('SERVED');
  const [transcriptId, setTranscriptId] = useState('');
  const [transcriptMessages, setTranscriptMessages] = useState<ServiceChatMessage[]>([]);
  const [selectedFlags, setSelectedFlags] = useState<string[]>([]); const [notes, setNotes] = useState('');
  const [formData, setFormData] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  async function load(filters = { from, to, serviceType }) {
    setBusy(true); setError('');
    try { setSessions(await listAdminServiceSessions({
      from: filters.from ? new Date(`${filters.from}T00:00:00+07:00`).toISOString() : undefined,
      to: filters.to ? new Date(`${filters.to}T23:59:59.999+07:00`).toISOString() : undefined,
      serviceType: filters.serviceType || undefined,
    })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'โหลดรายงานไม่สำเร็จ'); }
    finally { setBusy(false); }
  }
  useEffect(() => { getMe().then((me) => { setUser(me); if (me && staffRoles.includes(me.role)) { void load({ from: '', to: '', serviceType: '' }); void getAdminServiceForms().then(setServiceForms).catch(() => setServiceForms([])); } }); }, []);

  async function toggleTranscript(sessionId: string) {
    if (transcriptId === sessionId) { setTranscriptId(''); setTranscriptMessages([]); return; }
    setBusy(true); setError('');
    try {
      const msgs = await listAdminSessionMessages(sessionId);
      setTranscriptMessages(msgs);
      setTranscriptId(sessionId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'โหลดประวัติสนทนาไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  async function saveReport(event: FormEvent<HTMLFormElement>, sessionId: string) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await createServiceReport(sessionId, { outcome, actionFlags: selectedFlags, notes, formData });
      setNotice('บันทึกแบบฟอร์มรายงานแล้ว'); setActive(''); setSelectedFlags([]); setNotes(''); setFormData({});
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกรายงานไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  function exportCsv() {
    const header = ['วันที่', 'อำเภอ', 'ผู้ใช้บริการ', 'โทรศัพท์', 'กิจการ', 'บริการ', 'จำนวนข้อความ', 'ผลบริการ', 'การดำเนินการ', 'ข้อมูลแบบฟอร์ม', 'หมายเหตุ'];
    const rows = sessions.map((s) => [new Date(s.createdAt).toLocaleString('th-TH'), s.amphoeCode, s.displayName, s.phone || '', s.organization?.name || '', serviceNames[s.serviceType || ''] || '', s.messageCount, outcomeNames[s.reports[0]?.outcome || ''] || 'ยังไม่บันทึก', (s.reports[0]?.actionFlags || []).map((f) => flags.find(([key]) => key === f)?.[1] || f).join(', '), JSON.stringify(s.reports[0]?.formData || {}), s.reports[0]?.notes || '']);
    downloadBlob('otop-service-history.csv', `\uFEFF${[header, ...rows].map((r) => r.map(csvQuote).join(',')).join('\r\n')}`, 'text/csv;charset=utf-8');
  }
  async function exportExcel() {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('ประวัติบริการ');
    sheet.addRow(['วันที่', 'อำเภอ', 'ผู้ใช้บริการ', 'โทรศัพท์', 'กิจการ', 'บริการ', 'จำนวนข้อความ', 'ผลบริการ', 'การดำเนินการ', 'ข้อมูลแบบฟอร์ม', 'หมายเหตุ']);
    sessions.forEach((s) => sheet.addRow([
      new Date(s.createdAt).toLocaleString('th-TH'), s.amphoeCode, safeCell(s.displayName), safeCell(s.phone), safeCell(s.organization?.name),
      serviceNames[s.serviceType || ''] || '', s.messageCount, outcomeNames[s.reports[0]?.outcome || ''] || 'ยังไม่บันทึก',
      safeCell((s.reports[0]?.actionFlags || []).join(', ')), JSON.stringify(s.reports[0]?.formData || {}), safeCell(s.reports[0]?.notes),
    ]));
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17325C' } };
    sheet.columns.forEach((column) => { column.width = Math.min(36, Math.max(14, ...column.values!.map((value) => String(value ?? '').length + 2))); });
    const buffer = await workbook.xlsx.writeBuffer(); downloadBlob('otop-service-history.xlsx', buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  if (!user) return <main className="portal-shell"><section className="panel"><h1>เข้าสู่ระบบเพื่อดูรายงาน</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (!staffRoles.includes(user.role)) return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell report-page">
    <section className="portal-head"><p className="eyebrow">ADMIN • SERVICE HISTORY</p><h1>ประวัติและรายงานการให้บริการ</h1><p>{user.role === 'AMPHOE_OFFICER' ? `แสดงข้อมูลเฉพาะเขตรับผิดชอบ ${user.amphoeCode || ''}` : 'ค้นประวัติและบันทึกผลการให้บริการ'}</p></section>
    <section className="panel report-toolbar no-print">
      <label>ตั้งแต่<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label>ถึง<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      <label>ประเภทบริการ<select value={serviceType} onChange={(e) => setServiceType(e.target.value as ServiceType | '')}><option value="">ทั้งหมด</option>{Object.entries(serviceNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <button className="button primary" disabled={busy} onClick={() => load()}>ค้นหา</button>
      <div className="report-export"><button className="button outline" disabled={!sessions.length} onClick={exportCsv}>CSV</button><button className="button outline" disabled={!sessions.length} onClick={exportExcel}>Excel</button><button className="button outline" disabled={!sessions.length} onClick={() => window.print()}>PDF / พิมพ์</button></div>
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="form-success" role="status">{notice}</p>}
    <section className="panel"><h2>รายการผู้เข้าใช้บริการ ({sessions.length}{sessions.length === 500 ? '+' : ''})</h2>
      {sessions.length === 0 ? <p className="muted">ไม่พบประวัติในตัวกรองนี้</p> : <div className="import-table-wrap"><table className="import-table"><thead><tr><th>วันเวลา</th><th>อำเภอ</th><th>ผู้ติดต่อ / กิจการ</th><th>บริการ</th><th>ข้อความ</th><th>ผลล่าสุด</th><th className="no-print">แบบฟอร์ม</th></tr></thead><tbody>
        {sessions.map((session) => { const report = session.reports[0]; const form = serviceForms.find((item) => item.serviceType === session.serviceType); return <Fragment key={session.id}><tr><td>{new Date(session.createdAt).toLocaleString('th-TH')}</td><td>{session.amphoeCode}</td><td><strong>{session.displayName}</strong>{session.organization && <small>{session.organization.name}</small>}{session.phone && <small>{session.phone}</small>}</td><td>{serviceNames[session.serviceType || ''] || 'ทั่วไป'}</td><td>{session.messageCount}</td><td>{report ? `${outcomeNames[report.outcome] || report.outcome} · ${report.actor.displayName}` : 'ยังไม่บันทึก'}</td><td className="no-print action-row"><button className="mini-btn" type="button" onClick={() => toggleTranscript(session.id)}>{transcriptId === session.id ? 'ซ่อนแชท' : 'ดูแชท'}</button><button className="mini-btn" onClick={() => { setActive(active === session.id ? '' : session.id); setSelectedFlags(report?.actionFlags || []); setNotes(report?.notes || ''); setOutcome(report?.outcome || 'SERVED'); setFormData(report?.formData || {}); }}>บันทึกผล</button></td></tr>
          {transcriptId === session.id && <tr key={`${session.id}-chat`} className="report-detail-row"><td colSpan={7}><div><strong>ประวัติการสนทนา ({transcriptMessages.length} ข้อความ)</strong>{transcriptMessages.length === 0 ? <p className="muted">ยังไม่มีข้อความในเซสชันนี้</p> : <ul className="request-list" style={{ marginTop: '0.5rem' }}>{transcriptMessages.map((msg) => <li key={msg.id} className="request-item"><div><small>{msg.role === 'user' ? session.displayName : 'ผู้ช่วยข้อมูล OTOP'} · {new Date(msg.createdAt).toLocaleString('th-TH')}</small><p>{msg.content}</p></div></li>)}</ul>}</div></td></tr>}
          {active === session.id && <tr key={`${session.id}-form`} className="report-detail-row"><td colSpan={7}><form className="stack-form report-form" onSubmit={(event) => saveReport(event, session.id)}><label>ผลบริการ<select value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="SERVED">ให้บริการแล้ว</option><option value="FOLLOW_UP">นัดติดตาม</option><option value="REFERRED">ส่งต่อหน่วยงาน</option><option value="PENDING">รอดำเนินการ</option></select></label>
            <h3>{form?.title || 'รายการดำเนินการ'}</h3>{form?.fields?.length ? form.fields.map((field) => <label key={field.key}>{field.label}{field.type === 'checkbox' ? <input type="checkbox" checked={Boolean(formData[field.key])} onChange={(event) => { setFormData((old) => ({ ...old, [field.key]: event.target.checked })); setSelectedFlags((old) => event.target.checked ? [...new Set([...old, field.key])] : old.filter((item) => item !== field.key)); }} /> : field.type === 'textarea' ? <textarea required={field.required} value={String(formData[field.key] || '')} onChange={(event) => setFormData((old) => ({ ...old, [field.key]: event.target.value }))} /> : <input required={field.required} value={String(formData[field.key] || '')} onChange={(event) => setFormData((old) => ({ ...old, [field.key]: event.target.value }))} />}</label>) : <fieldset><legend>รายการดำเนินการ</legend>{flags.map(([key, label]) => <label key={key} className="report-check"><input type="checkbox" checked={selectedFlags.includes(key)} onChange={(event) => setSelectedFlags((old) => event.target.checked ? [...old, key] : old.filter((item) => item !== key))} />{label}</label>)}</fieldset>}
            <label>บันทึกสรุป<textarea required minLength={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label><button className="button primary" disabled={busy}>บันทึกแบบฟอร์ม</button></form></td></tr>}
        </Fragment>; })}
      </tbody></table></div>}
    </section>
  </main>;
}
