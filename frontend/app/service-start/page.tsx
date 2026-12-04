'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AreaItem, ServiceType, fetchAreas, startServiceChat } from '../lib/api';

const SERVICE_OPTIONS: Array<{ value: ServiceType; title: string }> = [
  { value: 'PRODUCT_DEVELOPMENT', title: 'พัฒนาผลิตภัณฑ์' },
  { value: 'STANDARDS', title: 'มาตรฐานสินค้า' },
  { value: 'FUNDING', title: 'แหล่งทุน' },
  { value: 'MARKET_ACCESS', title: 'ตลาดและประชาสัมพันธ์' },
];
const AREA_FALLBACK: AreaItem[] = [
  ['4601', 'เมืองกาฬสินธุ์'], ['4602', 'นามน'], ['4603', 'กมลาไสย'], ['4604', 'ร่องคำ'], ['4605', 'กุฉินารายณ์'], ['4606', 'เขาวง'],
  ['4607', 'ยางตลาด'], ['4608', 'ห้วยเม็ก'], ['4609', 'สหัสขันธ์'], ['4610', 'คำม่วง'], ['4611', 'ท่าคันโท'], ['4612', 'หนองกุงศรี'],
  ['4613', 'สมเด็จ'], ['4614', 'ห้วยผึ้ง'], ['4615', 'สามชัย'], ['4616', 'นาคู'], ['4617', 'ดอนจาน'], ['4618', 'ฆ้องชัย'],
].map(([code, nameTh]) => ({ code, nameTh, provinceCode: '46' }));

export default function ServiceStartPage() {
  const router = useRouter();
  const [identityType, setIdentityType] = useState<'ENTREPRENEUR' | 'GENERAL'>('ENTREPRENEUR');
  const [areas, setAreas] = useState<AreaItem[]>([]);
  const [registrationRef, setRegistrationRef] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [amphoeCode, setAmphoeCode] = useState('4601');
  const [service, setService] = useState<ServiceType | ''>('');
  const [consent, setConsent] = useState(false);
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchAreas().then((rows) => {
      const available = rows.length ? rows : AREA_FALLBACK;
      setAreas(available);
      if (available.length && !available.some((area) => area.code === amphoeCode)) setAmphoeCode(available[0].code);
    });
    const requested = new URLSearchParams(window.location.search).get('service');
    if (SERVICE_OPTIONS.some((option) => option.value === requested)) setService(requested as ServiceType);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (identityType === 'ENTREPRENEUR') {
        const cleanRef = registrationRef.normalize('NFKC').replace(/\s+/g, '');
        await startServiceChat({ identityType, registrationRef: cleanRef, displayName, consent: true, humanConfirmed: true, ...(service ? { serviceType: service } : {}) });
      } else {
        await startServiceChat({ identityType, amphoeCode, displayName, phone, consent: true, humanConfirmed: true, ...(service ? { serviceType: service } : {}) });
      }
      const query = service ? `?service=${service}` : '';
      router.replace(`/service-chat${query}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'เริ่มใช้บริการไม่สำเร็จ กรุณาตรวจสอบข้อมูล'); }
    finally { setBusy(false); }
  }

  return <main className="portal-shell service-start-shell">
    <section className="portal-head"><p className="eyebrow">OTOP ONE STOP SERVICE • กาฬสินธุ์</p><h1>เริ่มขอใช้บริการ</h1><p>เริ่มสนทนากับผู้ช่วยข้อมูล OTOP และเก็บประวัติไว้ในเบราว์เซอร์นี้</p></section>
    <section className="panel service-start-panel">
      <div className="identity-switch" role="tablist" aria-label="เลือกประเภทผู้ใช้">
        <button type="button" role="tab" aria-selected={identityType === 'ENTREPRENEUR'} className={identityType === 'ENTREPRENEUR' ? 'is-selected' : ''} onClick={() => setIdentityType('ENTREPRENEUR')}>ผู้ประกอบการสมาชิก</button>
        <button type="button" role="tab" aria-selected={identityType === 'GENERAL'} className={identityType === 'GENERAL' ? 'is-selected' : ''} onClick={() => setIdentityType('GENERAL')}>บุคคลทั่วไป</button>
      </div>
      <h2>{identityType === 'ENTREPRENEUR' ? 'ยืนยันข้อมูลผู้ประกอบการ' : 'ข้อมูลสำหรับประสานงาน'}</h2>
      <p className="muted">{identityType === 'ENTREPRENEUR' ? 'กรอกเลขทะเบียนของกิจการ และชื่อผู้ใช้บริการ เพื่อบันทึกว่าใครเป็นผู้ติดต่อ' : 'เลือกอำเภอ กรอกชื่อและเบอร์โทรศัพท์ เพื่อให้เจ้าหน้าที่ติดต่อกลับได้'}</p>
      {error && <div className="form-error" role="alert">
        <p>{error}</p>
        {identityType === 'ENTREPRENEUR' && <button type="button" className="button outline" onClick={() => { setIdentityType('GENERAL'); setError(''); }}>สลับไปใช้แบบบุคคลทั่วไป →</button>}
      </div>}
      <form className="stack-form" onSubmit={handleSubmit}>
        {identityType === 'ENTREPRENEUR' ? <>
          <label>เลขทะเบียน / เลขผู้ประกอบการ<input required minLength={3} maxLength={120} value={registrationRef} onChange={(e) => setRegistrationRef(e.target.value)} autoComplete="off" /></label>
          <label>ชื่อ-สกุล ผู้ใช้บริการ<input required minLength={2} maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" /></label>
        </> : <>
          <label>อำเภอ<select value={amphoeCode} onChange={(e) => setAmphoeCode(e.target.value)} required>{areas.map((area) => <option key={area.code} value={area.code}>{area.nameTh}</option>)}</select></label>
          <label>ชื่อ–นามสกุล<input required minLength={2} maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" /></label>
          <label>เบอร์โทรศัพท์<input required type="tel" inputMode="tel" autoComplete="tel" minLength={8} maxLength={24} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" /></label>
        </>}
        <label>หัวข้อบริการ (เลือกภายหลังก็ได้)<select value={service} onChange={(e) => setService(e.target.value as ServiceType | '')}><option value="">ขอคำแนะนำทั่วไป</option>{SERVICE_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.title}</option>)}</select></label>
        <section className="service-confirmations" aria-label="การยินยอมและยืนยันผู้ใช้">
          <p className="confirmation-heading">ยืนยันก่อนเข้าใช้บริการ</p>
          <label className="chat-consent confirmation-card"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required /><span><strong>ยินยอมให้จัดเก็บข้อมูล</strong><small>จัดเก็บชื่อ ข้อมูลติดต่อ และประวัติการสนทนาเพื่อให้บริการและประสานงานกับเจ้าหน้าที่</small></span></label>
          <label className="human-confirm confirmation-card"><input type="checkbox" checked={humanConfirmed} onChange={(e) => setHumanConfirmed(e.target.checked)} required /><span className="human-checkmark" aria-hidden="true">✓</span><span><strong>ฉันเป็นผู้ใช้บริการ ไม่ใช่ AI หรือหุ่นยนต์</strong><small>กรุณาทำเครื่องหมายเพื่อยืนยันก่อนเข้าใช้บริการ</small></span></label>
        </section>
        <p className="privacy-note">ระบบไม่ส่ง OTP ในขั้นตอนนี้ ประวัติจะเชื่อมกับเซสชันในเบราว์เซอร์นี้ หากล้างข้อมูลเว็บไซต์ อาจไม่สามารถเปิดประวัติเดิมได้</p>
        <button className="button primary service-enter-button" type="submit" disabled={busy || !consent || !humanConfirmed}>{busy ? 'กำลังเตรียมบริการ…' : 'เข้าใช้บริการ →'}</button>
      </form>
    </section>
  </main>;
}
