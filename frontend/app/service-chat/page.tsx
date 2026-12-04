'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RagCitation, ServiceChatMessage, ServiceChatSession, getServiceChatSession, sendServiceChatMessage } from '../lib/api';

const SERVICE_TITLES: Record<string, string> = {
  PRODUCT_DEVELOPMENT: 'พัฒนาผลิตภัณฑ์',
  STANDARDS: 'มาตรฐานสินค้า',
  FUNDING: 'แหล่งทุน',
  MARKET_ACCESS: 'ตลาดและประชาสัมพันธ์',
};
const QUICK_QUESTIONS = ['ต้องเตรียมข้อมูลอะไรบ้าง', 'ขอคำแนะนำพัฒนาผลิตภัณฑ์', 'ติดต่อเจ้าหน้าที่ได้อย่างไร'];

export default function ServiceChatPage() {
  const router = useRouter();
  const [session, setSession] = useState<ServiceChatSession | null>(null);
  const [messages, setMessages] = useState<ServiceChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [serviceTitle, setServiceTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const messageList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const requestedService = new URLSearchParams(window.location.search).get('service') || '';
    getServiceChatSession().then((current) => {
      setSession(current);
      setMessages(current.messages || []);
      setServiceTitle(SERVICE_TITLES[current.serviceType || requestedService] || 'สอบถามบริการ OTOP');
    }).catch(() => router.replace('/service-start')).finally(() => setLoading(false));
  }, [router]);

  useEffect(() => { messageList.current?.scrollTo({ top: messageList.current.scrollHeight, behavior: 'smooth' }); }, [messages, sending]);

  async function send(content: string) {
    const trimmed = content.trim();
    if (!trimmed || sending) return;
    setSending(true); setError(''); setInput('');
    try {
      const result = await sendServiceChatMessage(trimmed);
      setMessages((previous) => [...previous, result.userMessage, result.assistantMessage]);
    } catch (e) {
      setInput(trimmed);
      setError(e instanceof Error ? e.message : 'ส่งข้อความไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally { setSending(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); send(input); }

  if (loading) return <main className="portal-shell"><section className="panel">กำลังเปิดห้องสนทนา…</section></main>;
  if (!session) return <main className="portal-shell"><section className="panel"><h1>ไม่พบห้องสนทนา</h1><a className="button primary" href="/service-start">เริ่มใหม่ →</a></section></main>;

  return <main className="service-chat-shell">
    <header className="service-chat-top"><a className="service-chat-back" href="/">← หน้าแรก</a><div><p className="eyebrow">OTOP ONE STOP SERVICE • กาฬสินธุ์</p><h1>{serviceTitle}</h1><p>{session.displayName}{session.organization ? ` · ${session.organization.name}` : ''} · {session.organization?.amphoe?.nameTh || `อำเภอ${session.amphoeCode}`}</p></div><a className="mini-btn" href="/requests">ติดตามคำขอ</a></header>
    <section className="service-chat-panel" aria-label="ห้องสนทนาขอรับบริการ">
      <div className="service-chat-notice">ผู้ช่วยตอบจากข้อมูลบริการที่มีในระบบ หากต้องการยื่นคำขออย่างเป็นทางการ เลือก “ยื่นคำขอรับบริการ” ด้านล่าง</div>
      <div className="service-chat-messages" ref={messageList} aria-live="polite">
        {messages.length === 0 && <div className="service-chat-welcome"><span>สวัสดี {session.displayName}</span><p>ยินดีให้คำแนะนำเรื่องบริการ OTOP กาฬสินธุ์ เริ่มถามได้เลยครับ</p></div>}
        {messages.map((message) => <ChatBubble key={message.id} message={message} />)}
        {sending && <div className="service-chat-bubble assistant"><p>กำลังค้นข้อมูลและเตรียมคำตอบ…</p></div>}
      </div>
      {error && <p className="form-error service-chat-error" role="alert">{error}</p>}
      <div className="service-chat-quick">{QUICK_QUESTIONS.map((question) => <button type="button" key={question} disabled={sending} onClick={() => send(question)}>{question}</button>)}</div>
      <form className="service-chat-compose" onSubmit={submit}><textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="พิมพ์คำถามของคุณ…" rows={2} maxLength={500} disabled={sending} /><button className="button primary" disabled={sending || input.trim().length < 2}>{sending ? 'กำลังตอบ…' : 'ส่ง'}</button></form>
      <footer className="service-chat-actions"><a className="button outline" href="/requests">ไปยังหน้าคำขอรับบริการ →</a><span>ประวัติอยู่ในห้องสนทนานี้บนเบราว์เซอร์ที่ใช้อยู่</span></footer>
    </section>
  </main>;
}

function ChatBubble({ message }: { message: ServiceChatMessage }) {
  const citations = (message.citations || []) as RagCitation[];
  return <article className={`service-chat-bubble ${message.role}`}>
    <p>{message.content}</p>
    {citations.length > 0 && <details><summary>แหล่งข้อมูลอ้างอิง ({citations.length})</summary><ul>{citations.map((citation) => <li key={citation.documentId}>{citation.title}</li>)}</ul></details>}
    <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}</time>
  </article>;
}
