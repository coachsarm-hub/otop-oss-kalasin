const { prisma } = require('../lib/prisma');
const { getIntegrationSecret } = require('../lib/secret-store');
const { kalasinAmphoes } = require('./areas');

const SYSTEM_REFERENCE_DOCS = [
  {
    id: 'ref-services-4',
    title: 'บริการ 4 ด้านของ OTOP One Stop Service จังหวัดกาฬสินธุ์',
    sourceType: 'SYSTEM_REFERENCE',
    visibility: 'PUBLIC',
    content:
      'OTOP OSS จังหวัดกาฬสินธุ์ ให้บริการ 4 ด้าน ได้แก่ 1) องค์ความรู้และพัฒนาผลิตภัณฑ์ (บรรจุภัณฑ์ เรื่องเล่า/อัตลักษณ์) 2) มาตรฐานและการรับรอง (ตรวจความพร้อมและติดตามการประเมิน) 3) สิทธิประโยชน์และแหล่งทุน (คัดกรองและส่งต่อโครงการ) 4) ตลาดและประชาสัมพันธ์ (เชื่อมช่องทางขาย OHK Shop และกิจกรรมตลาด)',
    keywords: ['บริการ', '4 ด้าน', 'พัฒนาผลิตภัณฑ์', 'มาตรฐาน', 'แหล่งทุน', 'ตลาด', 'ประชาสัมพันธ์', 'ยื่นคำขอ'],
  },
  {
    id: 'ref-kalasin-areas',
    title: 'เขตบริการ 18 อำเภอ จังหวัดกาฬสินธุ์',
    sourceType: 'SYSTEM_REFERENCE',
    visibility: 'PUBLIC',
    content: `ครอบคลุมพื้นที่บริการ 18 อำเภอ (135 ตำบล 1,584 หมู่บ้าน) ได้แก่ ${kalasinAmphoes.map((a) => `${a.nameTh} (${a.code})`).join(', ')}`,
    keywords: ['อำเภอ', 'กาฬสินธุ์', '18 อำเภอ', 'นาคู', 'เขตบริการ', 'พื้นที่'],
  },
  {
    id: 'ref-ohk-shop',
    title: 'การเชื่อมช่องทางจำหน่าย OHK Shop',
    sourceType: 'SYSTEM_REFERENCE',
    visibility: 'PUBLIC',
    content:
      'ผู้ประกอบการสามารถเชื่อมลิงก์สินค้าจากร้านค้า OHK Shop (https://ohk-shop.com/) เพื่อประชาสัมพันธ์ผ่านระบบ OSS ได้ โดยการสั่งซื้อและสต็อกสินค้าดำเนินการบนแพลตฟอร์ม OHK Shop',
    keywords: ['ohk', 'shop', 'ร้านค้า', 'ขายสินค้า', 'ช้อป', 'ลิงก์สินค้า', 'ตลาด'],
  },
];

const STAFF_ROLES = new Set(['AMPHOE_OFFICER', 'PROVINCE_OFFICER', 'CENTRAL_OFFICER', 'SYSTEM_ADMIN', 'CONTENT_EDITOR']);

function resolveEffectiveAudience(requestedAudience, user) {
  if (requestedAudience === 'STAFF' && user && STAFF_ROLES.has(user.role)) {
    return 'STAFF';
  }
  return 'PUBLIC';
}

function searchReferenceKnowledge(query, amphoeCode) {
  const normalized = query.toLowerCase();
  const matched = SYSTEM_REFERENCE_DOCS.filter((doc) =>
    doc.keywords.some((kw) => normalized.includes(kw.toLowerCase()))
  );

  if (amphoeCode) {
    const area = kalasinAmphoes.find((a) => a.code === amphoeCode);
    if (area && !matched.some((d) => d.id === 'ref-kalasin-areas')) {
      matched.push(SYSTEM_REFERENCE_DOCS[1]);
    }
  }

  return matched.map((doc) => ({
    documentId: doc.id,
    title: doc.title,
    sourceType: doc.sourceType,
    content: doc.content,
  }));
}

async function retrieveApprovedChunks({ query, audience, amphoeCode, limit = 4 }) {
  const visibilities = audience === 'STAFF' ? ['PUBLIC', 'STAFF'] : ['PUBLIC'];
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 5);

  try {
    const chunks = await prisma.ragChunk.findMany({
      where: {
        document: {
          ingestStatus: 'INDEXED',
          visibility: { in: visibilities },
          ...(amphoeCode ? { OR: [{ amphoeCode: null }, { amphoeCode }] } : {}),
        },
        ...(terms.length > 0
          ? { OR: terms.map((term) => ({ content: { contains: term, mode: 'insensitive' } })) }
          : {}),
      },
      take: limit,
      include: {
        document: { select: { id: true, title: true, sourceType: true, sourceUri: true } },
      },
    });

    if (chunks.length > 0) {
      return chunks.map((c) => ({
        documentId: c.document.id,
        title: c.document.title,
        sourceType: c.document.sourceType,
        sourceUri: c.document.sourceUri || null,
        content: c.content,
      }));
    }
  } catch {
    // Database may not be connected in local preview; fall back to curated public reference docs.
  }

  return searchReferenceKnowledge(query, amphoeCode);
}

async function synthesizeAnswerWithOpenAI(query, chunks) {
  let apiKey = process.env.OPENAI_API_KEY;
  let configuredModel = process.env.OPENAI_MODEL;
  if (!apiKey) {
    try {
      apiKey = await getIntegrationSecret('OPENAI_API_KEY');
      configuredModel = configuredModel || await getIntegrationSecret('OPENAI_MODEL');
    } catch { return null; }
  }
  if (!apiKey || chunks.length === 0) {
    return null;
  }

  const model = configuredModel || 'gpt-4o-mini';
  const contextText = chunks
    .map((c, idx) => `[${idx + 1}] ${c.title}: ${c.content}`)
    .join('\n\n');

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 400,
      messages: [
        {
          role: 'system',
          content:
            'คุณคือผู้ช่วยสืบค้นข้อมูล OTOP One Stop Service จังหวัดกาฬสินธุ์ ตอบคำถามเป็นภาษาไทยอย่างกระชับ โดยอ้างอิงเฉพาะข้อมูลจากบริบทที่ให้เท่านั้น ห้ามแต่งข้อมูลเพิ่ม หากไม่มีข้อมูลในบริบทให้แจ้งว่าไม่พบข้อมูลที่ยืนยันได้',
        },
        {
          role: 'user',
          content: `บริบทอ้างอิง:\n${contextText}\n\nคำถาม: ${query}`,
        },
      ],
    }),
  });

  if (!res.ok) {
    return null;
  }
  const json = await res.json();
  return json?.choices?.[0]?.message?.content?.trim() || null;
}

async function queryKnowledgeBase({ query, requestedAudience = 'PUBLIC', amphoeCode, user = null }) {
  const audience = resolveEffectiveAudience(requestedAudience, user);
  const chunks = await retrieveApprovedChunks({ query, audience, amphoeCode });

  if (chunks.length === 0) {
    return {
      found: false,
      audience,
      answer: 'ไม่พบข้อมูลที่ตรงกับคำค้นในคลังความรู้ที่อนุมัติ กรุณาลองระบุคำค้น เช่น "บริการ 4 ด้าน", "18 อำเภอ" หรือ "OHK Shop"',
      citations: [],
    };
  }

  let answer = null;
  try {
    answer = await synthesizeAnswerWithOpenAI(query, chunks);
  } catch {
    answer = null;
  }

  if (!answer) {
    answer = chunks.map((c) => c.content).join('\n\n');
  }

  const citations = chunks.map((c) => ({
    documentId: c.documentId,
    title: c.title,
    sourceType: c.sourceType,
    sourceUri: c.sourceUri || null,
  }));

  return { found: true, audience, answer, citations };
}

module.exports = {
  resolveEffectiveAudience,
  searchReferenceKnowledge,
  queryKnowledgeBase,
};
