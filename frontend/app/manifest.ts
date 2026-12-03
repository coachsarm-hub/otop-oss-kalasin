import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'OTOP One Stop Service จังหวัดกาฬสินธุ์',
    short_name: 'OTOP กาฬสินธุ์',
    description: 'ศูนย์บริการครบวงจรเพื่อผู้ประกอบการ OTOP จังหวัดกาฬสินธุ์',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#fffaf4',
    theme_color: '#102b55',
    icons: [
      { src: '/icons/otop-app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/otop-app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}
