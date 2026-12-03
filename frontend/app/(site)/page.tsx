import { fetchAreas } from '../lib/api';

const services = [
  ['◇', 'พัฒนาผลิตภัณฑ์', 'ยกระดับสินค้าให้โดดเด่น มีมูลค่าเพิ่ม'],
  ['♙', 'มาตรฐานสินค้า', 'เตรียมความพร้อมและขอรับคำแนะนำ'],
  ['◎', 'แหล่งทุน', 'ค้นหาโครงการสนับสนุนที่เหมาะสม'],
  ['↗', 'ตลาดและประชาสัมพันธ์', 'เชื่อมช่องทางขายและกิจกรรมตลาด'],
];

export default async function HomePage() {
  const areas = await fetchAreas();
  const areaCount = areas.length > 0 ? areas.length : 18;

  return (
    <main className="site-shell">
      <header className="topbar">
        <a className="brand" href="/">
          ◇ OTOP <small>One Stop Service</small>
        </a>
        <nav>
          <a href="#services">บริการ 4 ด้าน</a>
          <a href="#shop">OHK Shop</a>
          <a href="/admin">สำหรับเจ้าหน้าที่</a>
        </nav>
        <a className="login" href="/login">
          เข้าสู่ระบบ / บัญชี
        </a>
      </header>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">
            OTOP One Stop Service <b>| กาฬสินธุ์</b>
          </p>
          <h1>
            พัฒนาสินค้าชุมชน
            <br />
            ให้พร้อมเติบโต
          </h1>
          <p>ศูนย์บริการครบวงจร เพื่อผู้ผลิต ผู้ประกอบการ OTOP และวิสาหกิจชุมชน จังหวัดกาฬสินธุ์</p>
          <p className="hero-sub">สนับสนุนการพัฒนาผลิตภัณฑ์ มาตรฐาน แหล่งทุน และตลาด ให้สินค้าชุมชนก้าวไกล</p>
          <div className="actions">
            <a className="button primary" href="/requests">
              เริ่มขอรับบริการ　→
            </a>
            <a className="button outline" id="shop" href="https://ohk-shop.com/" target="_blank" rel="noreferrer">
              🛒 ดูสินค้า OTOP
            </a>
          </div>
        </div>
        <div className="hero-image" role="img" aria-label="ผลิตภัณฑ์ชุมชนกาฬสินธุ์ ผ้าแพรวา กาแฟดริป 456 Coffee และอาหารพื้นถิ่น พร้อมผู้แทนชุมชน" />
      </section>
      <section className="services" id="services">
        {services.map(([icon, title, text]) => (
          <article className="service-card" key={title}>
            <span>{icon}</span>
            <div>
              <h2>{title}</h2>
              <p>{text}</p>
            </div>
            <b>›</b>
          </article>
        ))}
      </section>
      <section className="lower">
        <article className="journey">
          <h2>⚐　เส้นทางของฉัน</h2>
          <p>ติดตามสถานะคำขอรับบริการของคุณ</p>
          <div className="empty">เข้าสู่ระบบเพื่อดูคำขอและประวัติการให้บริการ</div>
          <a href="/requests">เข้าสู่ระบบเพื่อติดตาม　›</a>
        </article>
        <article className="shop-card">
          <h2>🛒　พร้อมช้อปบน OHK Shop</h2>
          <p>เลือกชมสินค้า OTOP กาฬสินธุ์คุณภาพจากชุมชน</p>
          <a className="button primary" href="https://ohk-shop.com/" target="_blank" rel="noreferrer">
            เยี่ยมชม OHK Shop　→
          </a>
          <small>การสั่งซื้อและข้อมูลสินค้าให้บริการโดย OHK Shop</small>
        </article>
      </section>
      <footer>OTOP One Stop Service จังหวัดกาฬสินธุ์　•　ข้อมูลเขตบริการ {areaCount} อำเภอ</footer>
    </main>
  );
}
