/** @type {import('next').NextConfig} */
const apiOrigin = (process.env.API_SERVER_BASE_URL || 'https://otop-oss-api-staging-production.up.railway.app').replace(/\/$/, '');
const nextConfig = {
  poweredByHeader: false,
  images: { unoptimized: true },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};
export default nextConfig;
