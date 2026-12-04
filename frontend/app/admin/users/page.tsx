'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AreaItem, AuthUser, createUserInvitation, fetchAreas, getMe, listUserInvitations, listUsers, ManagedUserItem, updateUserAccount, UserInvitationSummary, UserRole } from '../../lib/api';

const roles = [
  ['AMPHOE_OFFICER', 'Admin อำเภอ'],
  ['PROVINCE_OFFICER', 'Admin จังหวัด'],
  ['CENTRAL_OFFICER', 'เจ้าหน้าที่ส่วนกลาง'],
  ['CONTENT_EDITOR', 'ผู้ดูแลเนื้อหา'],
  ['SYSTEM_ADMIN', 'Super Admin'],
] as const;

const allRoleLabels: Record<string, string> = {
  ENTREPRENEUR: 'ผู้ประกอบการ',
  ...Object.fromEntries(roles),
};

export default function UserInvitationsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [invitations, setInvitations] = useState<UserInvitationSummary[]>([]);
  const [accounts, setAccounts] = useState<ManagedUserItem[]>([]);
  const [filterRole, setFilterRole] = useState<UserRole | ''>('');
  const [filterAmphoe, setFilterAmphoe] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<(typeof roles)[number][0]>('AMPHOE_OFFICER');
  const [amphoeCode, setAmphoeCode] = useState('');
  const [resetExisting, setResetExisting] = useState(false);
  const [inviteUrl, setInviteUrl] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function load(nextRole = filterRole, nextAmphoe = filterAmphoe) {
    const me = await getMe(); setUser(me);
    if (me?.role === 'SYSTEM_ADMIN') {
      const [history, areaList, userList] = await Promise.all([
        listUserInvitations(),
        fetchAreas(),
        listUsers({ role: nextRole || undefined, amphoeCode: nextAmphoe || undefined, limit: 100 }),
      ]);
      setInvitations(history);
      setAreas(areaList);
      setAccounts(userList);
    }
  }

  async function toggleUserActive(target: ManagedUserItem) {
    setBusy(true); setError(''); setNotice('');
    try {
      const updated = await updateUserAccount(target.id, { active: !target.active });
      setAccounts((items) => items.map((item) => (item.id === target.id ? updated : item)));
      setNotice(`${updated.active ? 'เปิดใช้งาน' : 'ระงับการใช้งาน'}บัญชี ${updated.displayName} แล้ว`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'อัปเดตสถานะบัญชีไม่สำเร็จ');
    } finally { setBusy(false); }
  }

  useEffect(() => { load().catch((cause) => setError(cause instanceof Error ? cause.message : 'โหลดข้อมูลไม่สำเร็จ')); }, []);

  async function createInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice(''); setInviteUrl('');
    try {
      const invitation = await createUserInvitation({ email, displayName: resetExisting ? undefined : displayName, role: resetExisting ? undefined : role, amphoeCode: !resetExisting && role === 'AMPHOE_OFFICER' ? amphoeCode : undefined, resetExisting });
      setInviteUrl(`${window.location.origin}/invite/${invitation.activationToken}`);
      setNotice(`สร้างลิงก์เชิญแล้ว ลิงก์นี้หมดอายุ ${new Date(invitation.expiresAt).toLocaleString('th-TH')}`);
      setEmail(''); setDisplayName(''); setAmphoeCode('');
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'สร้างลิงก์เชิญไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(inviteUrl); setNotice('คัดลอกลิงก์แล้ว โปรดส่งให้ผู้รับผ่านช่องทางที่ปลอดภัย'); }
    catch { setError('คัดลอกอัตโนมัติไม่ได้ กรุณาเลือกและคัดลอกลิงก์ด้วยตนเอง'); }
  }

  if (!user) return <main className="portal-shell"><section className="panel"><h1>เข้าสู่ระบบเพื่อจัดการคำเชิญ</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (user.role !== 'SYSTEM_ADMIN') return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell">
    <section className="portal-head"><p className="eyebrow">ADMIN • ACCESS CONTROL</p><h1>เชิญเจ้าหน้าที่เข้าใช้ระบบ</h1><p>ไม่ใช้รหัสผ่านจากไฟล์เดิม ผู้รับเป็นผู้ตั้งรหัสผ่านด้วยตนเอง</p></section>
    <section className="panel invite-panel">
      <h2>สร้างคำเชิญใหม่</h2>
      <form className="stack-form" onSubmit={createInvite}>
        <label>อีเมล<input required type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="invite-reset-choice"><input type="checkbox" checked={resetExisting} onChange={(event) => setResetExisting(event.target.checked)} />ตั้งรหัสผ่านใหม่สำหรับบัญชีที่มีอยู่แล้ว</label>
        {!resetExisting && <><label>ชื่อผู้รับเชิญ<input required minLength={2} maxLength={160} value={displayName} onChange={(event) => setDisplayName(event.target.value)} /></label>
          <label>บทบาท<select value={role} onChange={(event) => setRole(event.target.value as (typeof roles)[number][0])}>{roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          {role === 'AMPHOE_OFFICER' && <label>อำเภอ<select required value={amphoeCode} onChange={(event) => setAmphoeCode(event.target.value)}><option value="">เลือกอำเภอ</option>{areas.map((area) => <option key={area.code} value={area.code}>{area.nameTh}</option>)}</select></label>}
        </>}
        <button className="button primary" disabled={busy}>{busy ? 'กำลังสร้าง…' : 'สร้างลิงก์เชิญ'}</button>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="form-success" role="status">{notice}</p>}
      {inviteUrl && <div className="invite-link-box"><label htmlFor="invite-url">ลิงก์สำหรับส่งให้ผู้รับ (แสดงครั้งนี้ครั้งเดียว)</label><textarea id="invite-url" readOnly value={inviteUrl} rows={3} /><button className="button outline" type="button" onClick={copyInvite}>คัดลอกลิงก์</button><small>ผู้รับต้องตั้งรหัสผ่านอย่างน้อย 12 ตัวอักษรภายใน 24 ชั่วโมง ลิงก์ใช้ได้ครั้งเดียว</small></div>}
    </section>
    <section className="panel">
      <div className="admin-header">
        <h2>บัญชีผู้ใช้ในระบบ ({accounts.length})</h2>
        <div className="action-row">
          <select value={filterRole} onChange={(e) => { const v = e.target.value as UserRole | ''; setFilterRole(v); void load(v, filterAmphoe); }}>
            <option value="">ทุกบทบาท</option>
            {Object.entries(allRoleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select value={filterAmphoe} onChange={(e) => { setFilterAmphoe(e.target.value); void load(filterRole, e.target.value); }}>
            <option value="">ทุกอำเภอ</option>
            {areas.map((area) => <option key={area.code} value={area.code}>{area.nameTh}</option>)}
          </select>
        </div>
      </div>
      {accounts.length ? <div className="import-table-wrap"><table className="import-table"><thead><tr><th>ชื่อ</th><th>อีเมล</th><th>บทบาท</th><th>อำเภอ</th><th>สถานะ</th><th>จัดการ</th></tr></thead><tbody>
        {accounts.map((acc) => <tr key={acc.id}>
          <td>{acc.displayName}</td>
          <td>{acc.email}</td>
          <td>{allRoleLabels[acc.role] || acc.role}</td>
          <td>{areas.find((a) => a.code === acc.amphoeCode)?.nameTh || '—'}</td>
          <td>{acc.active ? 'ใช้งานอยู่' : 'ปิดใช้งาน'}</td>
          <td className="action-row">
            {acc.id !== user.id && <button type="button" className="mini-btn" disabled={busy} onClick={() => toggleUserActive(acc)}>{acc.active ? 'ระงับบัญชี' : 'เปิดใช้งาน'}</button>}
            <button type="button" className="mini-btn" onClick={() => { setEmail(acc.email); setResetExisting(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>รีเซ็ตรหัสผ่าน</button>
          </td>
        </tr>)}
      </tbody></table></div> : <p className="muted">ไม่พบบัญชีผู้ใช้ในตัวกรองนี้</p>}
    </section>
    <section className="panel"><div className="admin-header"><h2>ประวัติคำเชิญล่าสุด</h2><a className="button outline" href="/admin/users/import">นำเข้ารายชื่อ Admin อำเภอจาก Excel</a></div>{invitations.length ? <div className="import-table-wrap"><table className="import-table"><thead><tr><th>ชื่อ</th><th>อีเมล</th><th>บทบาท</th><th>อำเภอ</th><th>ประเภท</th><th>สถานะ</th><th>หมดอายุ</th></tr></thead><tbody>{invitations.map((item) => <tr key={item.id}><td>{item.displayName}</td><td>{item.email}</td><td>{roles.find(([value]) => value === item.role)?.[1] || item.role}</td><td>{areas.find((area) => area.code === item.amphoeCode)?.nameTh || '—'}</td><td>{item.isPasswordReset ? 'ตั้งรหัสผ่านใหม่' : 'เปิดบัญชีใหม่'}</td><td>{item.usedAt ? 'ใช้แล้ว/ยกเลิกแล้ว' : new Date(item.expiresAt) <= new Date() ? 'หมดอายุ' : 'รอใช้งาน'}</td><td>{new Date(item.expiresAt).toLocaleString('th-TH')}</td></tr>)}</tbody></table></div> : <p className="muted">ยังไม่มีประวัติคำเชิญ</p>}</section>
  </main>;
}
