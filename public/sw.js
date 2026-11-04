/*
 * Service worker do Hub: só recebe notificações push e abre a tela certa
 * ao tocar. Não guarda páginas nem dados em cache.
 */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let aviso = {}
  try {
    aviso = event.data ? event.data.json() : {}
  } catch {
    aviso = { titulo: 'Hub Canali Company', corpo: event.data ? event.data.text() : '' }
  }

  event.waitUntil(
    (async () => {
      // Com o Hub aberto e na frente, a própria página já toca o som e avisa.
      const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (janelas.some((j) => j.focused && j.visibilityState === 'visible')) return

      await self.registration.showNotification(aviso.titulo || 'Hub Canali Company', {
        body: aviso.corpo || '',
        tag: aviso.tag,
        renotify: Boolean(aviso.tag),
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: aviso.url || '/tasks' },
      })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const destino = new URL(event.notification.data?.url || '/tasks', self.location.origin).href

  event.waitUntil(
    (async () => {
      const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // Já tem o Hub aberto: leva essa janela para a tela do aviso.
      for (const j of janelas) {
        if (new URL(j.url).origin === self.location.origin && 'focus' in j) {
          await j.focus()
          if ('navigate' in j) await j.navigate(destino)
          return
        }
      }
      await self.clients.openWindow(destino)
    })(),
  )
})
