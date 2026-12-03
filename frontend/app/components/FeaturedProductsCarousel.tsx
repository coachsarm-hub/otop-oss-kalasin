'use client';

import { useEffect, useState } from 'react';
import { FeaturedOhkProduct, listFeaturedOhkProducts } from '../lib/api';

export default function FeaturedProductsCarousel() {
  const [products, setProducts] = useState<FeaturedOhkProduct[]>([]);
  const [index, setIndex] = useState(0);
  const [visibleCount, setVisibleCount] = useState(3);

  useEffect(() => { listFeaturedOhkProducts().then(setProducts).catch(() => setProducts([])); }, []);
  useEffect(() => {
    const updateCount = () => setVisibleCount(window.innerWidth < 620 ? 1 : window.innerWidth < 960 ? 2 : 3);
    updateCount();
    window.addEventListener('resize', updateCount);
    return () => window.removeEventListener('resize', updateCount);
  }, []);
  const maxIndex = Math.max(0, products.length - visibleCount);

  useEffect(() => { setIndex((current) => Math.min(current, maxIndex)); }, [maxIndex]);

  function move(delta: number) {
    setIndex((current) => Math.max(0, Math.min(maxIndex, current + delta)));
  }

  if (products.length === 0) return <section className="featured-products" aria-labelledby="featured-products-title">
    <header className="featured-products-head"><div><p className="eyebrow">ของดีจากชุมชนกาฬสินธุ์</p><h2 id="featured-products-title">สินค้าแนะนำจาก OHK Shop</h2><p>คัดสรรสินค้าชุมชนที่ดูแลโดย Admin อำเภอและ Super Admin</p></div><a className="button primary" href="https://ohk-shop.com/" target="_blank" rel="noreferrer">เยี่ยมชม OHK Shop　→</a></header>
    <div className="featured-empty"><span aria-hidden="true">🛍️</span><div><strong>กำลังคัดสรรของดีจากทั้ง 18 อำเภอ</strong><p>เมื่อผู้ดูแลเผยแพร่สินค้าแล้ว สินค้าจะแสดงในพื้นที่นี้</p></div></div>
  </section>;

  const visible = products.slice(index, index + visibleCount);
  return <section className="featured-products" aria-labelledby="featured-products-title">
    <header className="featured-products-head"><div><p className="eyebrow">ของดีจากชุมชนกาฬสินธุ์</p><h2 id="featured-products-title">สินค้าแนะนำจาก OHK Shop</h2><p>คัดสรรโดยผู้ดูแลพื้นที่ จากชุมชนในจังหวัดกาฬสินธุ์</p></div><div className="featured-controls"><button type="button" aria-label="สินค้าก่อนหน้า" onClick={() => move(-1)} disabled={index === 0}>‹</button><span>{index + 1}–{Math.min(index + visibleCount, products.length)} / {products.length}</span><button type="button" aria-label="สินค้าถัดไป" onClick={() => move(1)} disabled={index >= maxIndex}>›</button></div></header>
    <div className="featured-track">{visible.map((product) => <article className="featured-product-card" key={product.id}>
      <a className="featured-product-image" href={product.url} target="_blank" rel="noreferrer" aria-label={`ดูสินค้า ${product.productName} บน OHK Shop`}>
        {product.imageUrl ? <img src={product.imageUrl} alt={product.productName} loading="lazy" /> : <span aria-hidden="true">🛍️</span>}
      </a>
      <div className="featured-product-copy"><small>{product.organization.amphoe?.nameTh || `อำเภอ${product.organization.amphoeCode}`}</small><h3>{product.productName}</h3>{product.description && <p>{product.description}</p>}<a className="button primary" href={product.url} target="_blank" rel="noreferrer">เยี่ยมชม　↗</a></div>
    </article>)}</div>
    <div className="featured-shop-footer"><span>สั่งซื้อและตรวจสอบข้อมูลสินค้าได้ที่ OHK Shop</span><a href="https://ohk-shop.com/" target="_blank" rel="noreferrer">เยี่ยมชมร้านค้าทั้งหมด →</a></div>
  </section>;
}
