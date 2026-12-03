'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getMe, login } from '../lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      const user = await getMe();
      if (!user) throw new Error('เข้าสู่ระบบสำเร็จแต่ตรวจสอบบัญชีไม่สำเร็จ กรุณาลองอีกครั้ง');
      router.replace(user.role === 'ENTREPRENEUR' ? '/requests' : '/admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="portal-shell">
      <header className="topbar">
        <a className="brand" href="/">◇ OTOP <small>One Stop Service</small></a>
        <nav><a href="/">หน้าหลัก</a><a href="/requests">คำขอรับบริการ</a></nav>
      </header>
      <section className="panel" style={{ maxWidth: 520, margin: '64px auto', width: '100%' }}>
        <p className="eyebrow">OTOP ONE STOP SERVICE • กาฬสินธุ์</p>
        <h1>เข้าสู่ระบบ</h1>
        <p>สำหรับผู้ประกอบการและเจ้าหน้าที่พัฒนาชุมชน</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <form onSubmit={handleSubmit} className="stack-form">
          <label>อีเมล<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>รหัสผ่าน<input type="password" autoComplete="current-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button type="submit" className="button primary" disabled={loading}>{loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ →'}</button>
        </form>
      </section>
    </main>
  );
}
