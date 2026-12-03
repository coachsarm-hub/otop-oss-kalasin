'use client';

import { useState } from 'react';
import { publishLandingPage, saveLandingDraft } from '../../lib/api';

export default function LandingEditor() {
  const [title, setTitle] = useState('พัฒนาสินค้าชุมชนให้พร้อมเติบโต');
  const [subtitle, setSubtitle] = useState(
    'ศูนย์บริการครบวงจร เพื่อผู้ผลิต ผู้ประกอบการ OTOP และวิสาหกิจชุมชน จังหวัดกาฬสินธุ์'
  );
  const [draftId, setDraftId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSaveDraft() {
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const saved = await saveLandingDraft({
        slug: 'home',
        title,
        locale: 'th',
        content: { subtitle, heroImage: '/images/otop-kalasin-landing.jpg' },
      });
      setDraftId(saved.id);
      setNotice(`บันทึกร่างเวอร์ชัน ${saved.version} ลงฐานข้อมูลแล้ว (สถานะ: ${saved.status})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกร่างได้ (กรุณาเข้าสู่ระบบด้วยสิทธิ์ผู้ดูแลเนื้อหา)');
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (!draftId) {
      setError('กรุณาบันทึกร่างก่อนกดเผยแพร่');
      return;
    }
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const published = await publishLandingPage(draftId);
      setNotice(`เผยแพร่เวอร์ชัน ${published.version} เรียบร้อยแล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถเผยแพร่ได้ (ต้องใช้สิทธิ์ผู้อนุมัติระดับจังหวัด/ส่วนกลาง)');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="editor-shell">
      <a href="/admin">← กลับ Admin Panel</a>
      <header>
        <p className="eyebrow">CONTENT MANAGEMENT</p>
        <h1>ปรับแต่ง Landing Page</h1>
        <p>แก้ไขร่างเนื้อหา ดูตัวอย่าง และส่งเผยแพร่ผ่านระบบสิทธิ์</p>
      </header>
      <div className="editor-layout">
        <section className="editor-form">
          <label>
            ข้อความหัวเรื่อง
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
          </label>
          <label>
            ข้อความอธิบาย
            <textarea value={subtitle} onChange={(e) => setSubtitle(e.target.value)} rows={4} maxLength={500} />
          </label>
          <label>
            ภาพ Hero
            <input type="text" value="/images/otop-kalasin-landing.jpg" readOnly />
          </label>
          <div className="editor-actions">
            <button type="button" onClick={handleSaveDraft} disabled={saving}>
              {saving ? 'กำลังบันทึก...' : 'บันทึกร่าง'}
            </button>
            <button type="button" className="secondary" onClick={handlePublish} disabled={saving}>
              อนุมัติและเผยแพร่
            </button>
          </div>
          {notice && <p className="editor-notice">{notice}</p>}
          {error && <p className="form-error">{error}</p>}
          <p className="editor-warning">
            การบันทึกร่างต้องใช้สิทธิ์ CONTENT_EDITOR ขึ้นไป และการอนุมัติเผยแพร่สงวนไว้เฉพาะ PROVINCE_OFFICER / CENTRAL_OFFICER
          </p>
        </section>
        <section className="preview">
          <small>ตัวอย่างหน้าเว็บ</small>
          <h2>{title}</h2>
          <p>{subtitle}</p>
          <div className="preview-image" />
          <span>บริการ 4 ด้าน　•　OTOP กาฬสินธุ์</span>
        </section>
      </div>
    </main>
  );
}
