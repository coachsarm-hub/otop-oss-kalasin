import { notFound } from 'next/navigation';

const API_BASE_URL = `${(process.env.API_SERVER_BASE_URL || 'https://otop-oss-api-staging-production.up.railway.app').replace(/\/$/, '')}/api/v1`;

export default async function PublicContentPage({ params }: { params: { slug: string } }) {
  const response = await fetch(`${API_BASE_URL}/landing/page/${encodeURIComponent(params.slug)}`, { cache: 'no-store' }).catch(() => null);
  if (!response?.ok) notFound();
  const json = await response.json();
  const page = json.data as { title: string; content: Record<string, unknown> };
  const paragraphs = Array.isArray(page.content?.body) ? page.content.body.filter((item): item is string => typeof item === 'string') : [];
  return <main className="portal-shell"><article className="panel"><p className="eyebrow">OTOP ONE STOP SERVICE • กาฬสินธุ์</p><h1>{page.title}</h1>{paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</article></main>;
}
