const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  extractSearchTerms,
  rankChunks,
  deduplicateCitations,
  resolveEffectiveAudience,
  searchReferenceKnowledge,
  queryKnowledgeBase,
} = require('../src/services/rag-retriever');

describe('RAG Audience Scope Enforcement', () => {
  it('downgrades unauthenticated or entrepreneur STAFF requests to PUBLIC', () => {
    assert.equal(resolveEffectiveAudience('STAFF', null), 'PUBLIC');
    assert.equal(resolveEffectiveAudience('STAFF', { role: 'ENTREPRENEUR' }), 'PUBLIC');
  });

  it('allows STAFF audience for authenticated officers', () => {
    assert.equal(resolveEffectiveAudience('STAFF', { role: 'AMPHOE_OFFICER' }), 'STAFF');
    assert.equal(resolveEffectiveAudience('STAFF', { role: 'PROVINCE_OFFICER' }), 'STAFF');
  });
});

describe('RAG Reference Knowledge Retrieval', () => {
  it('returns grounded documents and citations for services, amphoes, and OHK Shop', () => {
    const services = searchReferenceKnowledge('บริการ 4 ด้านมีอะไรบ้าง');
    assert.ok(services.length >= 1);
    assert.ok(services[0].title.includes('บริการ 4 ด้าน'));

    const areas = searchReferenceKnowledge('อำเภอกาฬสินธุ์', '4616');
    assert.ok(areas.some((d) => d.content.includes('นาคู')));

    const ohk = searchReferenceKnowledge('OHK Shop');
    assert.ok(ohk.some((d) => d.content.includes('https://ohk-shop.com/')));
  });

  it('returns empty list when no evidence matches', () => {
    const none = searchReferenceKnowledge('ข้อมูลที่ไม่เกี่ยวข้องเลย xyz123');
    assert.equal(none.length, 0);
  });
});

describe('RAG Thai Segmentation, Ranking & OpenAI Synthesis', () => {
  it('segments Thai sentences without spaces and filters stop words', () => {
    const terms = extractSearchTerms('ขอรับรองมาตรฐานสินค้าต้องใช้เอกสารอะไร');
    assert.ok(terms.includes('มาตรฐาน'));
    assert.ok(terms.includes('สินค้า'));
    assert.ok(!terms.includes('อะไร'));
  });

  it('ranks chunks by term frequency, title match, and amphoe match', () => {
    const chunks = [
      { documentId: 'd1', title: 'ทั่วไป', content: 'ข้อมูลทั่วไปเกี่ยวกับสินค้า', amphoeCode: null },
      { documentId: 'd2', title: 'มาตรฐานสินค้า OTOP', content: 'แนวทางขอรับรองมาตรฐานและเอกสารประกอบ', amphoeCode: '4616' },
    ];
    const ranked = rankChunks(chunks, 'มาตรฐานสินค้า', ['มาตรฐาน', 'สินค้า'], '4616', 2);
    assert.equal(ranked[0].documentId, 'd2');
  });

  it('deduplicates citations by documentId and synthesizes via OpenAI with fallback', async () => {
    const citations = deduplicateCitations([
      { documentId: 'd1', title: 'Doc 1', sourceType: 'STAFF_SUBMISSION', sourceUri: null },
      { documentId: 'd1', title: 'Doc 1', sourceType: 'STAFF_SUBMISSION', sourceUri: null },
      { documentId: 'd2', title: 'Doc 2', sourceType: 'OFFICIAL_WEB', sourceUri: 'https://kalasin.cdd.go.th/' },
    ]);
    assert.equal(citations.length, 2);

    const mockDb = {
      ragChunk: {
        findMany: async () => [
          {
            content: 'ยื่นคำขอมาตรฐานได้ที่สำนักงานพัฒนาชุมชนอำเภอ',
            document: { id: 'd-std', title: 'คู่มือมาตรฐาน', sourceType: 'STAFF_SUBMISSION', sourceUri: null, amphoeCode: null },
          },
        ],
      },
    };

    const synthesized = await queryKnowledgeBase({
      query: 'ยื่นคำขอมาตรฐานได้ที่ไหน',
      deps: {
        db: mockDb,
        env: { OPENAI_API_KEY: 'sk-test', OPENAI_MODEL: 'gpt-4o-mini' },
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ choices: [{ message: { content: 'สามารถยื่นคำขอได้ที่สำนักงานพัฒนาชุมชนอำเภอ [1]' } }] }),
        }),
      },
    });
    assert.equal(synthesized.found, true);
    assert.ok(synthesized.answer.includes('[1]'));
    assert.equal(synthesized.citations.length, 1);

    const fallback = await queryKnowledgeBase({
      query: 'ยื่นคำขอมาตรฐานได้ที่ไหน',
      deps: {
        db: mockDb,
        env: { OPENAI_API_KEY: 'sk-test' },
        fetchImpl: async () => ({ ok: false, status: 500 }),
      },
    });
    assert.equal(fallback.found, true);
    assert.ok(fallback.answer.includes('สำนักงานพัฒนาชุมชนอำเภอ'));
  });
});
