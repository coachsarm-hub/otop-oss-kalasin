'use client';

import { FormEvent, useState } from 'react';
import { RagCitation, queryRag } from '../lib/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: RagCitation[];
}

const SUGGESTIONS = ['บริการ 4 ด้านมีอะไรบ้าง', 'เขตบริการ 18 อำเภอกาฬสินธุ์', 'การเชื่อมร้านค้า OHK Shop'];

export default function RagChatWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'สวัสดีครับ สอบถามข้อมูลบริการ OTOP กาฬสินธุ์, 18 อำเภอ หรือการเชื่อม OHK Shop ได้เลยครับ',
    },
  ]);

  async function sendQuery(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 2 || loading) return;

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const result = await queryRag({ query: trimmed, audience: 'PUBLIC' });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: result.answer,
          citations: result.citations,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'ไม่สามารถสืบค้นข้อมูลได้ในขณะนี้',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    sendQuery(input);
  }

  return (
    <div className="rag-widget-root" aria-live="polite">
      {open && (
        <section className="rag-drawer" aria-label="ผู้ช่วยสืบค้นข้อมูล OTOP">
          <header className="rag-header">
            <div>
              <strong>ผู้ช่วยสืบค้นข้อมูล OTOP</strong>
              <small>ตอบจากคลังความรู้ที่อนุมัติพร้อมอ้างอิง</small>
            </div>
            <button type="button" className="rag-close" onClick={() => setOpen(false)} aria-label="ปิดหน้าต่างแชท">
              ✕
            </button>
          </header>

          <div className="rag-suggestions">
            {SUGGESTIONS.map((item) => (
              <button key={item} type="button" onClick={() => sendQuery(item)} disabled={loading}>
                {item}
              </button>
            ))}
          </div>

          <div className="rag-messages">
            {messages.map((msg) => (
              <div key={msg.id} className={`rag-bubble ${msg.role}`}>
                <p>{msg.text}</p>
                {msg.citations && msg.citations.length > 0 && (
                  <div className="rag-citations">
                    <small>แหล่งอ้างอิง:</small>
                    <ul>
                      {msg.citations.map((c) => (
                        <li key={c.documentId}>{c.title}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
            {loading && <div className="rag-bubble assistant">กำลังสืบค้นข้อมูล...</div>}
          </div>

          <form className="rag-form" onSubmit={handleSubmit}>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="พิมพ์คำถาม เช่น บริการ 4 ด้าน..."
              minLength={2}
              maxLength={500}
              disabled={loading}
            />
            <button type="submit" disabled={loading || input.trim().length < 2}>
              ส่ง
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="rag-fab"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="เปิดแชทสืบค้นข้อมูล OTOP"
      >
        {open ? '✕ ปิดแชท' : '💬 สืบค้นข้อมูล OTOP'}
      </button>
    </div>
  );
}
