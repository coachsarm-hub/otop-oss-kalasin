'use client';

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';

const services = [
  {
    icon: '◇', title: 'พัฒนาผลิตภัณฑ์', summary: 'ยกระดับสินค้าให้โดดเด่น มีมูลค่าเพิ่ม',
    description: 'รับคำปรึกษาเพื่อพัฒนาผลิตภัณฑ์ OTOP ให้มีจุดเด่น สื่อสารอัตลักษณ์ชุมชน และพร้อมเติบโตในตลาด',
    steps: ['พูดคุยปัญหาและเป้าหมายของผลิตภัณฑ์', 'รับคำแนะนำด้านคุณภาพ บรรจุภัณฑ์ และเรื่องราวสินค้า', 'วางแนวทางพัฒนาร่วมกับเจ้าหน้าที่'],
    prepare: 'เตรียมรายละเอียดสินค้า รูปถ่าย และข้อมูลกลุ่ม/ผู้ผลิต (ถ้ามี)',
  },
  {
    icon: '♙', title: 'มาตรฐานสินค้า', summary: 'เตรียมความพร้อมและขอรับคำแนะนำ',
    description: 'รับคำแนะนำการเตรียมผลิตภัณฑ์และเอกสาร เพื่อเข้าสู่การตรวจประเมินหรือขอรับรองมาตรฐานที่เหมาะสม',
    steps: ['แจ้งประเภทสินค้าและมาตรฐานที่ต้องการ', 'ตรวจความพร้อมและรายการเอกสาร', 'รับคำแนะนำขั้นตอนการยื่นและติดตามผล'],
    prepare: 'เตรียมฉลากสินค้า ส่วนประกอบ/กระบวนการผลิต และเอกสารรับรองเดิม (ถ้ามี)',
  },
  {
    icon: '◎', title: 'แหล่งทุน', summary: 'ค้นหาโครงการสนับสนุนที่เหมาะสม',
    description: 'ช่วยคัดกรองและประสานข้อมูลโครงการสนับสนุนหรือแหล่งทุนที่สอดคล้องกับความพร้อมและแผนของกลุ่ม',
    steps: ['แจ้งความต้องการและวัตถุประสงค์การสนับสนุน', 'ตรวจคุณสมบัติและช่วงเวลาของโครงการ', 'ประสานช่องทางและแนวทางเตรียมข้อเสนอ'],
    prepare: 'เตรียมข้อมูลกลุ่ม แผนงาน งบประมาณโดยประมาณ และเอกสารนิติบุคคล/กลุ่ม (ถ้ามี)',
  },
  {
    icon: '↗', title: 'ตลาดและประชาสัมพันธ์', summary: 'เชื่อมช่องทางขายและกิจกรรมตลาด',
    description: 'รับคำปรึกษาการนำเสนอสินค้า การประชาสัมพันธ์ และการเชื่อมช่องทางตลาด เช่น OHK Shop ตามความเหมาะสม',
    steps: ['ประเมินสินค้าและกลุ่มลูกค้าเป้าหมาย', 'วางแนวทางเนื้อหา ภาพ และช่องทางตลาด', 'ประสานโอกาสเข้าร่วมกิจกรรมหรือเชื่อมร้านค้า'],
    prepare: 'เตรียมรูปสินค้า รายละเอียดสินค้า ราคา/ขนาดบรรจุ และลิงก์ร้านค้า (ถ้ามี)',
  },
];

const districts = [
  'เมืองกาฬสินธุ์', 'นามน', 'กมลาไสย', 'ร่องคำ', 'กุฉินารายณ์', 'เขาวง', 'ยางตลาด', 'ห้วยเม็ก', 'สหัสขันธ์',
  'คำม่วง', 'ท่าคันโท', 'หนองกุงศรี', 'สมเด็จ', 'ห้วยผึ้ง', 'สามชัย', 'นาคู', 'ดอนจาน', 'ฆ้องชัย',
];

const CONTACT = {
  phone: '043811274',
  phoneLabel: '0-4381-1274 ต่อ 115',
  email: 'cddkalasin@gmail.com',
  officialUrl: 'https://kalasin.cdd.go.th/th/eform2/item/index/id/1',
};

const SERVICE_CODES = ['PRODUCT_DEVELOPMENT', 'STANDARDS', 'FUNDING', 'MARKET_ACCESS'];

export default function ServiceDirectory() {
  const [selected, setSelected] = useState<number | null>(null);
  const [showDistricts, setShowDistricts] = useState(false);
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState('');
  const visibleDistricts = useMemo(() => districts.filter((name) => name.includes(query.trim())), [query]);

  useEffect(() => {
    if (selected === null) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { setSelected(null); setShowDistricts(false); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selected]);

  function close() { setSelected(null); setShowDistricts(false); setDistrict(''); setQuery(''); }
  function handleCardKey(event: KeyboardEvent<HTMLElement>, index: number) {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(index); }
  }

  return <>
    <section className="services" id="services" aria-label="บริการ OTOP 4 ด้าน">
      {services.map((service, index) => <article
        className="service-card service-card-button" key={service.title} role="button" tabIndex={0}
        aria-haspopup="dialog" onClick={() => setSelected(index)} onKeyDown={(event) => handleCardKey(event, index)}
      >
        <span aria-hidden="true">{service.icon}</span>
        <div><h2>{service.title}</h2><p>{service.summary}</p></div><b aria-hidden="true">›</b>
      </article>)}
    </section>

    {selected !== null && <div className="service-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section className="service-modal" role="dialog" aria-modal="true" aria-labelledby="service-modal-title">
        <header className="service-modal-header">
          <div className="service-modal-icon" aria-hidden="true">{showDistricts ? '⌖' : services[selected].icon}</div>
          <div><small>OTOP ONE STOP SERVICE • กาฬสินธุ์</small><h2 id="service-modal-title">{showDistricts ? 'ติดต่อศูนย์บริการอำเภอ' : services[selected].title}</h2><p>{showDistricts ? 'เลือกอำเภอ เพื่อประสานสำนักงานพัฒนาชุมชนพื้นที่' : services[selected].summary}</p></div>
          <button className="service-modal-close" type="button" onClick={close} aria-label="ปิดหน้าต่าง">×</button>
        </header>
        {!showDistricts ? <div className="service-modal-body">
          <p className="service-modal-description">{services[selected].description}</p>
          <div className="service-info-grid">
            <div className="service-info-card"><h3>ขั้นตอนรับบริการ</h3><ol>{services[selected].steps.map((step) => <li key={step}>{step}</li>)}</ol></div>
            <div className="service-info-card service-prepare"><h3>ควรเตรียมข้อมูล</h3><p>{services[selected].prepare}</p><small>เจ้าหน้าที่จะแนะนำเอกสารเพิ่มเติมตามกรณี</small></div>
          </div>
          <div className="service-modal-actions"><a className="button primary" href={`/service-start?service=${SERVICE_CODES[selected]}`}>ขอใช้บริการผ่านแชท　→</a><button className="button outline" type="button" onClick={() => setShowDistricts(true)}>ติดต่อศูนย์อำเภอ　→</button><button className="button outline" type="button" onClick={close}>ปิด</button></div>
        </div> : <div className="service-modal-body">
          <label className="district-search-label" htmlFor="district-search">ค้นหาอำเภอ</label>
          <input id="district-search" className="district-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="พิมพ์ชื่ออำเภอ เช่น สมเด็จ" autoFocus />
          <div className="district-list" role="listbox" aria-label="รายชื่ออำเภอกาฬสินธุ์">
            {visibleDistricts.map((name) => <button type="button" role="option" aria-selected={district === name} className={district === name ? 'district-option is-selected' : 'district-option'} key={name} onClick={() => setDistrict(name)}><span>{name}</span><b>{district === name ? '✓' : '›'}</b></button>)}
            {visibleDistricts.length === 0 && <p className="district-empty">ไม่พบอำเภอที่ค้นหา</p>}
          </div>
          <div className="district-contact-card">
            <div><small>ช่องทางประสานงานกลาง • สำนักงาน พช. จังหวัดกาฬสินธุ์</small><h3>{district ? `ขอประสานสำนักงาน พช. อำเภอ${district}` : 'เลือกอำเภอเพื่อระบุพื้นที่ประสานงาน'}</h3><p>โทร {CONTACT.phoneLabel} · อีเมล {CONTACT.email}</p><small>สำนักงานจังหวัดจะช่วยประสานไปยังสำนักงานพัฒนาชุมชนอำเภอที่เลือก</small></div>
            <div className="district-contact-actions"><a className={district ? 'button primary' : 'button primary is-disabled'} aria-disabled={!district} href={district ? `tel:${CONTACT.phone}` : undefined} aria-label={`โทรสำนักงานพัฒนาชุมชนจังหวัด ${CONTACT.phoneLabel}`}>โทรติดต่อ</a><a className={district ? 'button outline' : 'button outline is-disabled'} aria-disabled={!district} href={district ? `mailto:${CONTACT.email}?subject=${encodeURIComponent(`ขอประสานงาน OTOP อำเภอ${district}`)}` : undefined}>ส่งอีเมล</a></div>
          </div>
          <a className="official-contact-link" href={CONTACT.officialUrl} target="_blank" rel="noreferrer">ดูข้อมูลติดต่อจากเว็บไซต์ พช. จังหวัดกาฬสินธุ์ ↗</a>
          <div className="service-modal-actions"><button className="button outline" type="button" onClick={() => setShowDistricts(false)}>← กลับรายละเอียดบริการ</button></div>
        </div>}
      </section>
    </div>}
  </>;
}
