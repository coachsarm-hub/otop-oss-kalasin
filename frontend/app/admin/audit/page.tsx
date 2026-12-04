'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuditLogItem, AuthUser, getMe, listAuditLogs } from '../../lib/api';

const allowedRoles = ['SYSTEM_ADMIN', 'CENTRAL_OFFICER', 'PROVINCE_OFFICER'];
const RESOURCE_TYPES = [
  'User', 'UserInvitation', 'Organization', 'DataImportBatch',
  'ServiceRequest', 'ServiceChatSession', 'RagDocument', 'OhkShopLink', 'SystemSettings', 'SystemMaintenance',
];

export default function AdminAuditPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [resourceType, setResourceType] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(type = resourceType) {
    setBusy(true); setError('');
    try {
      setLogs(await listAuditLogs({ resourceType: type || undefined, limit: 100 }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'โหลดบันทึกตรวจสอบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    getMe().then((me) => {
      setUser(me);
      if (me && allowedRoles.includes(me.role)) void load('');
    });
  }, []);

  if (!user) return <main className="portal-shell"><section className="panel"><h1>เข้าสู่ระบบเพื่อดูบันทึกตรวจสอบ</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (!allowedRoles.includes(user.role)) return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return (
    <main className="portal-shell">
      <section className="portal-head">
        <p className="eyebrow">ADMIN • AUDIT LOG</p>
        <h1>บันทึกตรวจสอบระบบ (Audit Log)</h1>
        <p>ติดตามประวัติการเข้าถึง แก้ไขสิทธิ์ นำเข้าข้อมูล และการเปลี่ยนแปลงสถานะสำคัญ</p>
      </section>
      <section className="panel report-toolbar">
        <label>
          ประเภททรัพยากร
          <select value={resourceType} onChange={(e) => { setResourceType(e.target.value); void load(e.target.value); }}>
            <option value="">ทั้งหมด</option>
            {RESOURCE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </label>
        <button type="button" className="button outline" disabled={busy} onClick={() => load()}>{busy ? 'กำลังโหลด…' : 'รีเฟรช'}</button>
        <a className="button outline" href="/admin">กลับหน้า Admin</a>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      <section className="panel">
        <h2>รายการล่าสุด ({logs.length})</h2>
        {logs.length === 0 ? <p className="muted">ยังไม่มีบันทึกในหมวดหมู่นี้</p> : (
          <div className="import-table-wrap">
            <table className="import-table">
              <thead><tr><th>วันเวลา</th><th>ผู้กระทำ</th><th>การกระทำ</th><th>ทรัพยากร</th><th>รายละเอียด</th></tr></thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td>{new Date(log.createdAt).toLocaleString('th-TH')}</td>
                    <td>{log.actor ? `${log.actor.displayName} (${log.actor.role})` : 'ระบบ / สาธารณะ'}</td>
                    <td><strong>{log.action}</strong></td>
                    <td>{log.resourceType}{log.resourceId ? <small>{log.resourceId.slice(0, 8)}…</small> : null}</td>
                    <td><small>{log.after ? JSON.stringify(log.after) : '—'}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
