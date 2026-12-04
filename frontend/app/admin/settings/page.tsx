'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AdminSettings, AuthUser, getAdminSettings, getMe, listLandingDrafts, publishLandingPage, saveAdminSettings, saveLandingDraft } from '../../lib/api';

const defaults: AdminSettings = { integrations: {}, templates: [], forms: [] };
const services = [['PRODUCT_DEVELOPMENT', 'พัฒนาผลิตภัณฑ์'], ['STANDARDS', 'มาตรฐานสินค้า'], ['FUNDING', 'แหล่งทุน'], ['MARKET_ACCESS', 'ตลาดและประชาสัมพันธ์']] as const;

export default function AdminSettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<AdminSettings>(defaults);
  const [pages, setPages] = useState<Array<{ id: string; slug: string; title: string; status: string; content: Record<string, unknown> }>>([]);
  const [keys, setKeys] = useState({ openAiApiKey: '', openAiModel: 'gpt-4o-mini', resendApiKey: '', emailFrom: '' });
  const [template, setTemplate] = useState({ key: 'user_invitation', subject: 'คำเชิญเข้าใช้ระบบ OTOP One Stop Service', body: 'สวัสดี {{name}}\n\nตั้งรหัสผ่านได้ที่ {{link}}\nลิงก์หมดอายุ {{expiry}}' });
  const [formJson, setFormJson] = useState('[]');
  const [slug, setSlug] = useState(''); const [title, setTitle] = useState(''); const [content, setContent] = useState('');
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);

  async function load() {
    const me = await getMe(); setUser(me);
    if (me?.role !== 'SYSTEM_ADMIN') return;
    const [data, draftPages] = await Promise.all([getAdminSettings(), listLandingDrafts()]);
    setSettings(data); setPages(draftPages);
    const invite = data.templates.find((item) => item.key === 'user_invitation'); if (invite) setTemplate(invite);
    setFormJson(JSON.stringify(data.forms.length ? data.forms : services.map(([serviceType, label]) => ({ serviceType, title: label, fields: [{ key: 'request', label: 'รายละเอียดที่ต้องการรับคำปรึกษา', type: 'textarea', required: true }], active: true })), null, 2));
  }
  useEffect(() => { load().catch((cause) => setError(cause instanceof Error ? cause.message : 'โหลดข้อมูลไม่สำเร็จ')); }, []);

  async function saveSettings(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const forms = JSON.parse(formJson) as AdminSettings['forms'];
      await saveAdminSettings({ integrations: keys, templates: [template], forms });
      setKeys({ ...keys, openAiApiKey: '', resendApiKey: '' });
      setNotice('บันทึกการตั้งค่าแล้ว คีย์ลับจะไม่แสดงซ้ำ'); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function createPage(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { const saved = await saveLandingDraft({ slug, title, locale: 'th', content: { body: content.split('\n').filter(Boolean) } }); setNotice('บันทึกหน้าเป็นฉบับร่างแล้ว'); setSlug(''); setTitle(''); setContent(''); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกหน้าไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function publish(id: string) {
    setBusy(true); setError(''); setNotice('');
    try { await publishLandingPage(id); setNotice('เผยแพร่หน้าเว็บไซต์แล้ว'); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'เผยแพร่ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  if (!user) return <main className="portal-shell"><section className="panel"><h1>กำลังตรวจสอบบัญชี</h1></section></main>;
  if (user.role !== 'SYSTEM_ADMIN') return <main className="portal-shell"><section className="panel"><h1>หน้านี้สำหรับ Super Admin</h1><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell">
    <section className="portal-head"><p className="eyebrow">SUPER ADMIN • CONFIGURATION</p><h1>ตั้งค่าระบบและเนื้อหา</h1><p>จัดการ API, แม่แบบอีเมล, แบบฟอร์มบริการ และหน้าเว็บไซต์</p></section>
    {error && <p className="panel form-error" role="alert">{error}</p>}{notice && <p className="panel form-success" role="status">{notice}</p>}
    <form className="panel stack-form" onSubmit={saveSettings}>
      <h2>การเชื่อมต่อ AI และอีเมล</h2>
      <p>API key เข้ารหัสก่อนบันทึก และระบบจะแสดงเฉพาะสถานะว่ามีค่าแล้ว</p>
      <label>OpenAI API key {settings.integrations.OPENAI_API_KEY?.configured && <small>ตั้งค่าแล้ว</small>}<input type="password" autoComplete="new-password" value={keys.openAiApiKey} onChange={(e) => setKeys({ ...keys, openAiApiKey: e.target.value })} placeholder="เว้นว่างเพื่อใช้ค่าเดิม" /></label>
      <label>โมเดลตอบคำถาม<input value={keys.openAiModel} onChange={(e) => setKeys({ ...keys, openAiModel: e.target.value })} /></label>
      <label>Resend API key {settings.integrations.RESEND_API_KEY?.configured && <small>ตั้งค่าแล้ว</small>}<input type="password" autoComplete="new-password" value={keys.resendApiKey} onChange={(e) => setKeys({ ...keys, resendApiKey: e.target.value })} placeholder="เว้นว่างเพื่อใช้ค่าเดิม" /></label>
      <label>ผู้ส่งอีเมลที่ยืนยันแล้ว<input value={keys.emailFrom} onChange={(e) => setKeys({ ...keys, emailFrom: e.target.value })} placeholder="OTOP OSS <no-reply@example.org>" /></label>
      <div className="notice">การส่งอีเมลอัตโนมัติยังไม่เปิดใช้งาน ระบบยังให้คัดลอกลิงก์เชิญไปส่งเอง</div>
      <h2>แม่แบบอีเมลเชิญผู้ใช้</h2>
      <label>หัวเรื่อง<input value={template.subject} onChange={(e) => setTemplate({ ...template, subject: e.target.value })} /></label>
      <label>เนื้อหา (ใช้ {'{{name}}'}, {'{{link}}'}, {'{{expiry}}'})<textarea rows={5} value={template.body} onChange={(e) => setTemplate({ ...template, body: e.target.value })} /></label>
      <h2>แบบฟอร์มบริการ</h2>
      <p>แก้ JSON รายการฟิลด์ได้: serviceType, title, fields (key, label, type, required), active</p>
      <label>แบบฟอร์ม JSON<textarea rows={12} spellCheck={false} value={formJson} onChange={(e) => setFormJson(e.target.value)} /></label>
      <button className="button primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}</button>
    </form>
    <section className="panel stack-form">
      <h2>เพิ่มหน้าเว็บไซต์</h2>
      <form className="stack-form" onSubmit={createPage}>
        <label>ที่อยู่หน้า (slug)<input required pattern="[a-z0-9-]+" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="ข่าวสาร-otop" /></label>
        <label>ชื่อหน้า<input required minLength={2} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>เนื้อหา (หนึ่งบรรทัดต่อหนึ่งย่อหน้า)<textarea required rows={5} value={content} onChange={(e) => setContent(e.target.value)} /></label>
        <button className="button outline" disabled={busy}>บันทึกฉบับร่าง</button>
      </form>
      <h2>หน้าเว็บไซต์</h2>
      {pages.map((page) => <article className="notice" key={page.id}><b>{page.title}</b><span>/{page.slug} · {page.status}</span>{page.status !== 'PUBLISHED' && <button className="button primary" disabled={busy} onClick={() => publish(page.id)}>เผยแพร่</button>}{page.status === 'PUBLISHED' && <a href={`/pages/${encodeURIComponent(page.slug)}`} target="_blank" rel="noreferrer">เปิดหน้าเว็บไซต์</a>}</article>)}
    </section>
  </main>;
}
