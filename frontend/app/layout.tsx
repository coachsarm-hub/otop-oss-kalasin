import type { Metadata, Viewport } from 'next';
import RagChatWidget from './components/RagChatWidget';
import SiteNavigation from './components/SiteNavigation';
import PwaRegistrar from './components/PwaRegistrar';
import './styles.css';

export const metadata: Metadata = {
  title: 'OTOP One Stop Service | กาฬสินธุ์',
  description: 'ศูนย์บริการครบวงจรเพื่อผู้ประกอบการ OTOP จังหวัดกาฬสินธุ์',
  referrer: 'no-referrer',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/otop-app-icon-192.png', apple: '/icons/otop-app-icon-180.png' },
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'OTOP กาฬสินธุ์' },
};

export const viewport: Viewport = { themeColor: '#102b55' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th">
      <body>
        <SiteNavigation />
        {children}
        <PwaRegistrar />
        <RagChatWidget />
      </body>
    </html>
  );
}
