import type { MetadataRoute } from 'next'

/**
 * Permite instalar o Hub na tela de início do celular. No iPhone isso é
 * obrigatório para receber notificação push (exigência da Apple).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Hub Canali Company',
    short_name: 'Hub Canali',
    start_url: '/tasks',
    scope: '/',
    display: 'standalone',
    background_color: '#0b1424',
    theme_color: '#0b1424',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      // Versão com mais margem: o Android recorta o ícone em círculo.
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
