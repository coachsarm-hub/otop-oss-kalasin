'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthUser, FeaturedOhkProduct, OrganizationItem, createFeaturedOhkProduct,
  getMe, listFeaturedOhkProducts, listFeaturedProductOrganizations, reorderFeaturedOhkProducts, updateFeaturedOhkProduct,
} from '../../lib/api';

const MANAGERS = ['SYSTEM_ADMIN', 'AMPHOE_OFFICER'];

export default function GoodKalasinAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [products, setProducts] = useState<FeaturedOhkProduct[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationItem[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [productName, setProductName] = useState('');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const me = await getMe();
    setUser(me);
    if (me && MANAGERS.includes(me.role)) {
      const [rows, orgs] = await Promise.all([listFeaturedOhkProducts(true), listFeaturedProductOrganizations()]);
      setProducts(rows);
      setOrganizations(orgs);
      setOrganizationId((current) => current || orgs[0]?.id || '');
    }
  }

  useEffect(() => { load().catch((e) => setError(e instanceof Error ? e.message : 'โหลดข้อมูลไม่สำเร็จ')); }, []);

  async function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await createFeaturedOhkProduct({ organizationId, productName, url, imageUrl: imageUrl || undefined, description: description || undefined });
      setProductName(''); setUrl(''); setImageUrl(''); setDescription('');
      setNotice('เพิ่มสินค้าแล้ว สินค้าจะยังไม่แสดงหน้าเว็บจนกว่าจะกดเผยแพร่');
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'เพิ่มสินค้าไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function changeProduct(product: FeaturedOhkProduct, patch: Partial<Pick<FeaturedOhkProduct, 'sortOrder' | 'published' | 'featured'>>) {
    setBusy(true); setError(''); setNotice('');
    try { await updateFeaturedOhkProduct(product.id, patch); await load(); setNotice('บันทึกการเปลี่ยนแปลงแล้ว'); }
    catch (e) { setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  async function moveProduct(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= products.length) return;
    const reordered = [...products];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setBusy(true); setError(''); setNotice('');
    try { await reorderFeaturedOhkProducts(reordered.map((product) => product.id)); await load(); setNotice('บันทึกลำดับสินค้าแล้ว'); }
    catch (e) { setError(e instanceof Error ? e.message : 'จัดลำดับไม่สำเร็จ'); }
    finally { setBusy(false); }
  }

  if (!user) return <main className="portal-shell"><section className="panel" style={{ maxWidth: 640, margin: '64px auto' }}><h1>เข้าสู่ระบบเพื่อจัดการของดีกาฬสินธุ์</h1><a className="button primary" href="/login">เข้าสู่ระบบ →</a></section></main>;
  if (!MANAGERS.includes(user.role)) return <main className="portal-shell"><section className="panel"><h1>ไม่มีสิทธิ์เข้าถึง</h1><p>ฟังก์ชันนี้สงวนไว้สำหรับ Admin อำเภอและ Super Admin</p><button className="button outline" onClick={() => router.push('/admin')}>กลับหน้า Admin</button></section></main>;

  return <main className="portal-shell">
    <section className="portal-head"><p className="eyebrow">ADMIN • ของดีกาฬสินธุ์</p><h1>จัดการสินค้าแนะนำ OHK Shop</h1><p>{user.role === 'SYSTEM_ADMIN' ? 'Super Admin จัดการสินค้าได้ทุกอำเภอ' : `Admin อำเภอจัดการได้เฉพาะกิจการในพื้นที่รับผิดชอบ${user.amphoeCode ? ` (${user.amphoeCode})` : ''}`}</p></section>
    {error && <div className="panel form-error" role="alert">{error}</div>}{notice && <div className="panel form-success" role="status">{notice}</div>}
    <div className="portal-grid">
      <section className="panel"><h2>เพิ่มสินค้าแนะนำ</h2><p className="muted">กรอกลิงก์สินค้าจาก OHK Shop และข้อมูลประกอบ ลำดับเริ่มต้นเรียงตามเวลาเพิ่ม</p>
        <form className="stack-form" onSubmit={addProduct}>
          <label>กิจการ / กลุ่มผู้ผลิต<select required value={organizationId} onChange={(e) => setOrganizationId(e.target.value)}><option value="">เลือกกิจการ</option>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name} · {org.amphoe?.nameTh || org.amphoeCode}</option>)}</select></label>
          <label>ชื่อสินค้า<input required maxLength={200} value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="เช่น ผ้าแพรวา" /></label>
          <label>ลิงก์สินค้า OHK Shop<input required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://ohk-shop.com/..." /></label>
          <label>ลิงก์ภาพสินค้า (HTTPS)<input type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." /></label>
          <label>คำบรรยายสั้น<textarea maxLength={500} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="จุดเด่นของสินค้าและแหล่งผลิต" /></label>
          <button className="button primary" disabled={busy || !organizationId}>{busy ? 'กำลังบันทึก...' : 'เพิ่มสินค้า'}</button>
          {organizations.length === 0 && <small className="muted">ยังไม่มีกิจการในพื้นที่นี้ กรุณาเพิ่มข้อมูลกิจการก่อน</small>}
        </form>
      </section>
      <section className="panel"><h2>รายการสินค้า ({products.length})</h2><p className="muted">กดเผยแพร่เพื่อให้แสดงในสไลด์ “ของดีกาฬสินธุ์” บนหน้าแรก</p>
        {products.length === 0 ? <p className="muted">ยังไม่มีสินค้าในขอบเขตที่จัดการได้</p> : <ul className="request-list">{products.map((product, index) => <li className="request-item" key={product.id}>
          <div className="featured-admin-product">
            {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <span aria-hidden="true">🛍️</span>}
            <div><span className="status-pill">{product.published ? 'เผยแพร่แล้ว' : 'ฉบับร่าง'}</span><h3>{product.productName}</h3><p>{product.organization.name} · {product.organization.amphoe?.nameTh || product.organization.amphoeCode}</p><a href={product.url} target="_blank" rel="noreferrer">เปิดลิงก์สินค้า ↗</a></div>
          </div>
          <div className="action-row"><button type="button" className="mini-btn" disabled={busy || index === 0} onClick={() => moveProduct(index, -1)}>↑ เลื่อนขึ้น</button><button type="button" className="mini-btn" disabled={busy || index === products.length - 1} onClick={() => moveProduct(index, 1)}>↓ เลื่อนลง</button><button type="button" className="mini-btn" disabled={busy} onClick={() => changeProduct(product, { published: !product.published })}>{product.published ? 'ซ่อน' : 'เผยแพร่'}</button></div>
        </li>)}</ul>}
      </section>
    </div>
  </main>;
}
