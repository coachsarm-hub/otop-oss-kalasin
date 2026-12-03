const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveEffectiveAudience, searchReferenceKnowledge } = require('../src/services/rag-retriever');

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
