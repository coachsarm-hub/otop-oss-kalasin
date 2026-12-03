import type { Metadata } from 'next';
import RagChatWidget from './components/RagChatWidget';
import './styles.css';

export const metadata: Metadata = {
  title: 'OTOP One Stop Service | กาฬสินธุ์',
  description: 'ศูนย์บริการครบวงจรเพื่อผู้ประกอบการ OTOP จังหวัดกาฬสินธุ์',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th">
      <body>
        {children}
        <RagChatWidget />
      </body>
    </html>
  );
}
