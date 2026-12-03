'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> };
type NavItem = { href: string; label: string; icon: string };

const publicItems: NavItem[] = [
  { href: '/', label: 'หน้าหลัก', icon: 'home' },
  { href: '/#services', label: 'บริการ 4 ด้าน', icon: 'grid' },
  { href: '/requests', label: 'ติดตามคำขอ', icon: 'track' },
  { href: 'https://ohk-shop.com/', label: 'OHK Shop', icon: 'shop' },
  { href: '/login', label: 'เข้าสู่ระบบ / บัญชี', icon: 'user' },
  { href: '/admin', label: 'สำหรับเจ้าหน้าที่', icon: 'shield' },
];
const adminItems: NavItem[] = [
  { href: '/admin', label: 'ภาพรวม Admin', icon: 'grid' },
  { href: '/requests', label: 'คำขอรับบริการ', icon: 'track' },
  { href: '/admin/landing', label: 'ปรับหน้า Landing Page', icon: 'image' },
  { href: '/admin/knowledge', label: 'คลังความรู้ RAG', icon: 'book' },
  { href: '/', label: 'กลับหน้าประชาชน', icon: 'home' },
];

function MenuIcon({ name }: { name: string }) {
  const common = { width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const paths: Record<string, ReactNode> = {
    home: <><path d='m3 10 9-7 9 7'/><path d='M5 9v11h14V9M9 20v-6h6v6'/></>,
    grid: <><rect x='4' y='4' width='6' height='6' rx='1'/><rect x='14' y='4' width='6' height='6' rx='1'/><rect x='4' y='14' width='6' height='6' rx='1'/><rect x='14' y='14' width='6' height='6' rx='1'/></>,
    track: <><circle cx='12' cy='12' r='9'/><path d='M8 12h8M12 8l4 4-4 4'/></>,
    shop: <><path d='M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 2-1.6L21 8H6'/><circle cx='10' cy='20' r='1'/><circle cx='18' cy='20' r='1'/></>,
    user: <><circle cx='12' cy='8' r='4'/><path d='M4 21a8 8 0 0 1 16 0'/></>,
    shield: <><path d='M12 3 20 6v5c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6z'/><path d='m9 12 2 2 4-4'/></>,
    image: <><rect x='3' y='4' width='18' height='16' rx='2'/><circle cx='8.5' cy='9' r='1.5'/><path d='m21 15-5-5L5 20'/></>,
    book: <><path d='M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z'/><path d='M4 5v17M8 7h8M8 11h8'/></>,
  };
  return <svg {...common} aria-hidden='true'>{paths[name] || paths.grid}</svg>;
}

export function BrandLogo() {
  return <a className='brand' href='/' aria-label='OTOP กาฬสินธุ์ วิถีศิลป์ไทย หน้าแรก'><img className='brand-logo' src='/images/otop-kalasin-logo.png' alt='OTOP กาฬสินธุ์ วิถีศิลป์ไทย One Stop Service' /></a>;
}

export default function SiteNavigation() {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith('/admin');
  const links = isAdmin ? adminItems : publicItems;
  const mobileItems = isAdmin ? adminItems.slice(0, 4) : [publicItems[0], publicItems[1], publicItems[2], publicItems[4]];
  const [menuOpen, setMenuOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosHelp, setShowIosHelp] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setIsInstalled(standalone);
    const ua = navigator.userAgent;
    setIsIos(/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    const onInstalled = () => { setIsInstalled(true); setInstallPrompt(null); setShowIosHelp(false); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);
  useEffect(() => { setMenuOpen(false); setShowIosHelp(false); }, [pathname]);

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  return <>
    <div className='site-navigation'>
      <header className='topbar'>
        <BrandLogo />
        <nav className={`top-nav ${menuOpen ? 'is-open' : ''}`} id='primary-navigation' aria-label='เมนูหลัก'>
          {links.map((item) => <a key={item.href + item.label} href={item.href} onClick={() => setMenuOpen(false)}><MenuIcon name={item.icon}/><span>{item.label}</span></a>)}
          {!isInstalled && installPrompt && <button className='nav-install' type='button' onClick={installApp}><span aria-hidden='true'>↓</span> ติดตั้งแอป</button>}
          {!isInstalled && isIos && <button className='nav-install' type='button' onClick={() => setShowIosHelp((value) => !value)} aria-expanded={showIosHelp}><span aria-hidden='true'>＋</span> เพิ่มไปหน้าจอโฮม</button>}
          {showIosHelp && <p className='ios-install-help' role='status'>ใน Safari แตะปุ่มแชร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม” เพื่อเปิด OTOP OSS แบบแอป</p>}
        </nav>
        <button className='mobile-menu-toggle' type='button' aria-controls='primary-navigation' aria-expanded={menuOpen} aria-label={menuOpen ? 'ปิดเมนู' : 'เปิดเมนู'} onClick={() => setMenuOpen((value) => !value)}>
          {menuOpen ? <svg aria-hidden='true' viewBox='0 0 24 24'><path d='m6 6 12 12M18 6 6 18'/></svg> : <svg aria-hidden='true' viewBox='0 0 24 24'><path d='M3 6h18M3 12h18M3 18h18'/></svg>}<span>{menuOpen ? 'ปิด' : 'เมนู'}</span>
        </button>
      </header>
    </div>
    <nav className='mobile-bottom-nav' aria-label='เมนูด่วน'>
      {mobileItems.map((item) => <a key={item.href + item.label} href={item.href} aria-current={pathname === item.href ? 'page' : undefined}><MenuIcon name={item.icon}/><span>{item.label}</span></a>)}
    </nav>
  </>;
}
