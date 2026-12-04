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
const THAI_STOP_WORDS = new Set([
  'ที่', 'ของ', 'ใน', 'และ', 'หรือ', 'เป็น', 'มี', 'ได้', 'จะ', 'ให้', 'ต้อง', 'อะไร',
  'บ้าง', 'ไหม', 'ครับ', 'ค่ะ', 'คะ', 'นะ', 'คือ', 'การ', 'ความ', 'กับ', 'จาก', 'ไป',
  'มา', 'อยู่', 'แล้ว', 'ยัง', 'ไม่', 'ว่า', 'เรื่อง', 'แบบ', 'ช่วย', 'สอบถาม', 'อยาก',
]);

const wordSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('th', { granularity: 'word' })
  : null;

function extractSearchTerms(query, maxTerms = 10) {
  const normalized = String(query || '').trim().toLocaleLowerCase('th-TH');
  if (!normalized) return [];

  const tokens = [];
  if (wordSegmenter) {
    for (const part of wordSegmenter.segment(normalized)) {
      if (!part.isWordLike) continue;
      const word = part.segment.trim();
      if (word.length >= 2 && !THAI_STOP_WORDS.has(word)) tokens.push(word);
    }
  }
  for (const part of normalized.split(/\s+/)) {
    const word = part.trim();
    if (word.length >= 2 && !THAI_STOP_WORDS.has(word)) tokens.push(word);
  }

  return [...new Set(tokens)].slice(0, maxTerms);
}

function rankChunks(chunks, query, terms, amphoeCode, limit = 4) {
  const normalizedQuery = String(query || '').trim().toLocaleLowerCase('th-TH');
  const scored = chunks.map((chunk, index) => {
    const title = String(chunk.title || '').toLocaleLowerCase('th-TH');
    const content = String(chunk.content || '').toLocaleLowerCase('th-TH');
    let score = 0;

    if (normalizedQuery.length >= 3) {
      if (title.includes(normalizedQuery)) score += 6;
      if (content.includes(normalizedQuery)) score += 4;
    }
    for (const term of terms) {
      if (title.includes(term)) score += 3;
      if (content.includes(term)) score += 2;
    }
    if (amphoeCode && chunk.amphoeCode === amphoeCode) score += 2;

    return { chunk, score, index };
  });

  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
  return scored.slice(0, limit).map((item) => item.chunk);
}

function resolveEffectiveAudience(requestedAudience, user) {
  if (requestedAudience === 'STAFF' && user && STAFF_ROLES.has(user.role)) {
    return 'STAFF';
  }
  return 'PUBLIC';
}

function searchReferenceKnowledge(query, amphoeCode) {
  const normalized = String(query || '').toLocaleLowerCase('th-TH');
  const terms = extractSearchTerms(normalized);
  const matched = SYSTEM_REFERENCE_DOCS.filter((doc) => {
    if (doc.keywords.some((kw) => normalized.includes(kw.toLowerCase()))) return true;
    const haystack = `${doc.title} ${doc.content}`.toLocaleLowerCase('th-TH');
    return terms.length > 0 && terms.filter((term) => haystack.includes(term)).length >= 2;
  });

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
    sourceUri: null,
    content: doc.content,
  }));
}

async function retrieveApprovedChunks({ query, audience, amphoeCode, limit = 4, db = prisma }) {
  const visibilities = audience === 'STAFF' ? ['PUBLIC', 'STAFF'] : ['PUBLIC'];
  const terms = extractSearchTerms(query);
  const candidateLimit = Math.max(limit * 4, 16);

  try {
    const chunks = await db.ragChunk.findMany({
      where: {
        document: {
          ingestStatus: 'INDEXED',
          visibility: { in: visibilities },
          ...(amphoeCode ? { OR: [{ amphoeCode: null }, { amphoeCode }] } : {}),
        },
        ...(terms.length > 0
          ? {
              OR: terms.flatMap((term) => [
                { content: { contains: term, mode: 'insensitive' } },
                { document: { title: { contains: term, mode: 'insensitive' } } },
              ]),
            }
          : {}),
      },
      take: candidateLimit,
      include: {
        document: { select: { id: true, title: true, sourceType: true, sourceUri: true, amphoeCode: true } },
      },
    });

    if (chunks.length > 0) {
      const mapped = chunks.map((c) => ({
        documentId: c.document.id,
        title: c.document.title,
        sourceType: c.document.sourceType,
        sourceUri: c.document.sourceUri || null,
        amphoeCode: c.document.amphoeCode || null,
        content: c.content,
      }));
      return rankChunks(mapped, query, terms, amphoeCode, limit);
    }
  } catch {
    // Database may not be connected in local preview; fall back to curated public reference docs.
  }

  return searchReferenceKnowledge(query, amphoeCode);
}

async function synthesizeAnswerWithOpenAI(
  query,
  chunks,
  { fetchImpl = fetch, getSecret = getIntegrationSecret, env = process.env } = {}
) {
  let apiKey = env.OPENAI_API_KEY;
  let configuredModel = env.OPENAI_MODEL;
  if (!apiKey) {
    try {
      apiKey = await getSecret('OPENAI_API_KEY');
      configuredModel = configuredModel || await getSecret('OPENAI_MODEL');
    } catch {
      return null;
    }
  }
  if (!apiKey || chunks.length === 0) {
    return null;
  }

  const model = (configuredModel || 'gpt-4o-mini').trim();
  const contextText = chunks
    .map((c, idx) => `[${idx + 1}] ${c.title}: ${c.content}`)
    .join('\n\n');

  const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 450,
      messages: [
        {
          role: 'system',
          content:
            'คุณคือผู้ช่วยสืบค้นข้อมูล OTOP One Stop Service จังหวัดกาฬสินธุ์ ตอบคำถามเป็นภาษาไทยอย่างกระชับ ชัดเจน และอ้างอิงหมายเลขแหล่งข้อมูล เช่น [1], [2] เฉพาะข้อมูลจากบริบทที่ให้เท่านั้น ห้ามแต่งข้อมูลเพิ่ม หากไม่มีข้อมูลในบริบทให้แจ้งว่าไม่พบข้อมูลที่ยืนยันได้',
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

function deduplicateCitations(chunks) {
  const seen = new Set();
  const citations = [];
  for (const c of chunks) {
    if (seen.has(c.documentId)) continue;
    seen.add(c.documentId);
    citations.push({
      documentId: c.documentId,
      title: c.title,
      sourceType: c.sourceType,
      sourceUri: c.sourceUri || null,
    });
  }
  return citations;
}

async function queryKnowledgeBase({ query, requestedAudience = 'PUBLIC', amphoeCode, user = null, deps = {} }) {
  const audience = resolveEffectiveAudience(requestedAudience, user);
  const chunks = await retrieveApprovedChunks({ query, audience, amphoeCode, db: deps.db });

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
    answer = await synthesizeAnswerWithOpenAI(query, chunks, deps);
  } catch {
    answer = null;
  }

  if (!answer) {
    answer = chunks.map((c) => c.content).join('\n\n');
  }

  const citations = deduplicateCitations(chunks);

  return { found: true, audience, answer, citations };
}

module.exports = {
  extractSearchTerms,
  rankChunks,
  deduplicateCitations,
  resolveEffectiveAudience,
  searchReferenceKnowledge,
  retrieveApprovedChunks,
  synthesizeAnswerWithOpenAI,
  queryKnowledgeBase,
};
