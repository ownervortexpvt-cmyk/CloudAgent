import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Vortex Cloud Agent',
    short_name: 'Vortex',
    description: 'Build, push and deploy apps with AI agents — from any device.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0b0f14',
    theme_color: '#2563eb',
    icons: [{ src: '/icon.png', sizes: '512x512', type: 'image/png' }],
  }
}
