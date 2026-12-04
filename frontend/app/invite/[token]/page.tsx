'use client';

import { FormEvent, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { acceptUserInvitation } from '../../lib/api';

export default function AcceptInvitationPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    if (password !== confirmation) { setError('รหัสผ่านทั้งสองช่องไม่ตรงกัน'); return; }
    setBusy(true);
    try {
      await acceptUserInvitation(params.token, password);
      router.replace('/login?invited=1');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'ลิงก์เชิญใช้ไม่ได้หรือหมดอายุ'); }
    finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card invite-card">
    <p className="eyebrow">OTOP ONE STOP SERVICE</p><h1>ตั้งรหัสผ่านเพื่อเปิดใช้บัญชี</h1>
    <p className="auth-sub">สร้างรหัสผ่านอย่างน้อย 12 ตัวอักษร ลิงก์เชิญใช้ได้ครั้งเดียวและหมดอายุภายใน 24 ชั่วโมง</p>
    <form className="auth-form" onSubmit={submit}>
      <label>รหัสผ่านใหม่<input required type="password" minLength={12} maxLength={200} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>ยืนยันรหัสผ่าน<input required type="password" minLength={12} maxLength={200} autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'กำลังตั้งรหัสผ่าน…' : 'ตั้งรหัสผ่านและเปิดบัญชี'}</button>
    </form>
  </section></main>;
}
