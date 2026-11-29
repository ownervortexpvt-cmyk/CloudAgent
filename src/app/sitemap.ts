import type { MetadataRoute } from 'next'

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.PUBLIC_URL || 'https://vortex-cloud-agent.pages.dev'
  const pages = ['/', '/landing', '/pricing', '/legal', '/privacy', '/terms', '/refund', '/contact']
  return pages.map((p) => ({ url: `${base}${p === '/' ? '' : p}`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: p === '/' ? 1 : 0.6 }))
}
