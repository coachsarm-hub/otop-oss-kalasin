'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuthUser, getMe, RagAdminDocument, approveRagDocument, createRagDocument, listRagDocuments, rejectRagDocument, fetchRagSourcePreview } from '../../lib/api';

const editors = ['SYSTEM_ADMIN', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'CONTENT_EDITOR'];
const approvers = ['SYSTEM_ADMIN', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER'];

export default function KnowledgeAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [documents, setDocuments] = useState<RagAdminDocument[]>([]);
  const [title, setTitle] = useState('');
  const [sourceUri, setSourceUri] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'STAFF'>('STAFF');
  const [amphoeCode, setAmphoeCode] = useState('');
  const [content, setContent] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fetchingSource, setFetchingSource] = useState(false);

  async function load() {
    const me = await getMe();
    setUser(me);
    if (me && editors.includes(me.role)) setDocuments(await listRagDocuments());
  }

  useEffect(() => { load().catch((err) => setError(err instanceof Error ? err.message : 'โหลดข้อมูลไม่สำเร็จ')); }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await createRagDocument({ title, sourceUri: sourceUri || undefined, visibility, amphoeCode: amphoeCode || null, content });
      setTitle(''); setSourceUri(''); setAmphoeCode(''); setContent('');
      setNotice('ส่งเอกสารเข้าคิวตรวจทานแล้ว เอกสารจะยังไม่ถูกใช้ตอบจนกว่าจะอนุมัติ');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'บันทึกเอกสารไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function review(id: string, approve: boolean) {
    setBusy(true); setError(''); setNotice('');
    try {
      if (approve) await approveRagDocument(id); else await rejectRagDocument(id);
      setNotice(approve ? 'อนุมัติเอกสารและเปิดให้ค้นหาแล้ว' : 'ปฏิเสธเอกสารแล้ว');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'ดำเนินการไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function loadSourcePreview() {
    if (!sourceUri.trim()) return;
    setFetchingSource(true); setError(''); setNotice('');
    try {
      const preview = await fetchRagSourcePreview(sourceUri.trim());
      setTitle(preview.title); setContent(preview.content); setSourceUri(preview.sourceUri);
      setNotice('ดึงร่างเนื้อหาจากเว็บกรมการพัฒนาชุมชนแล้ว กรุณาตรวจแก้ก่อนส่งเข้าคิวอนุมัติ');
    } catch (err) { setError(err instanceof Error ? err.message : 'ดึงข้อมูลจากเว็บต้นทางไม่สำเร็จ'); }
    finally { setFetchingSource(false); }
  }

  if (!user) return <main className="portal-shell"><section className="panel" style={{ maxWidth: 640, margin: '64px auto' }}><h1>เข้าสู่ระบบเพื่อจัดการคลังความรู้</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (!editors.includes(user.role)) return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><p>บัญชีนี้ไม่มีสิทธิ์จัดการคลังความรู้</p><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell">
    <section className="portal-head"><p className="eyebrow">ADMIN • KNOWLEDGE BASE</p><h1>จัดการคลังความรู้ RAG</h1><p>ส่งข้อมูลเข้าตรวจทาน กำหนดการมองเห็น และเผยแพร่เมื่อได้รับอนุมัติ</p></section>
    {error && <div className="panel form-error" role="alert">{error}</div>}{notice && <div className="panel form-success">{notice}</div>}
    <div className="portal-grid">
      <section className="panel"><h2>เพิ่มเอกสารเพื่อทบทวน</h2><form className="stack-form" onSubmit={handleSubmit}>
        <label>ชื่อเอกสาร<input required minLength={3} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>ลิงก์แหล่งอ้างอิง (ถ้ามี)<input type="url" value={sourceUri} onChange={(e) => setSourceUri(e.target.value)} placeholder="https://kalasin.cdd.go.th/..." /></label>
        <button type="button" className="button outline" disabled={!sourceUri.trim() || fetchingSource} onClick={loadSourcePreview}>{fetchingSource ? 'กำลังดึงข้อมูล…' : 'ดึงร่างจากเว็บกรมการพัฒนาชุมชน'}</button>
        <label>การมองเห็น<select value={visibility} onChange={(e) => setVisibility(e.target.value as 'PUBLIC' | 'STAFF')}><option value="STAFF">เจ้าหน้าที่</option><option value="PUBLIC">สาธารณะ</option></select></label>
        <label>รหัสอำเภอ (เว้นว่างเมื่อเป็นข้อมูลระดับจังหวัด)<input value={amphoeCode} onChange={(e) => setAmphoeCode(e.target.value)} placeholder="เช่น 4616" /></label>
        <label>เนื้อหา<textarea required minLength={20} maxLength={50000} rows={10} value={content} onChange={(e) => setContent(e.target.value)} /></label>
        <button className="button primary" disabled={busy}>{busy ? 'กำลังบันทึก...' : 'ส่งตรวจทาน'}</button>
      </form></section>
      <section className="panel"><h2>เอกสารล่าสุด ({documents.length})</h2>{documents.length === 0 ? <p className="muted">ยังไม่มีเอกสาร</p> : <ul className="request-list">{documents.map((doc) => <li className="request-item" key={doc.id}><div><span className="status-pill">{doc.ingestStatus}</span><h3>{doc.title}</h3><p>{doc.visibility} • {doc.amphoeCode || 'ระดับจังหวัด'} • {doc.chunkCount} ส่วน</p>{doc.sourceUri && <a href={doc.sourceUri} target="_blank" rel="noreferrer">แหล่งอ้างอิง ↗</a>}</div>{approvers.includes(user.role) && doc.ingestStatus === 'PENDING' && <div className="action-row"><button className="mini-btn" disabled={busy} onClick={() => review(doc.id, true)}>อนุมัติ</button><button className="mini-btn" disabled={busy} onClick={() => review(doc.id, false)}>ปฏิเสธ</button></div>}</li>)}</ul>}</section>
    </div>
  </main>;
}
