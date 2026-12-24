// Intercepts Android PWA Web Share Target POST /share-target requests
// Stores shared image files in CacheStorage and redirects to /share-target?shared=1
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData()
          const files = formData.getAll('photos')
          const cache = await caches.open('catchup-share-target-v1')
          const keys = await cache.keys()
          await Promise.all(keys.map((k) => cache.delete(k)))

          let idx = 0
          for (const entry of files) {
            if (entry && typeof entry.arrayBuffer === 'function') {
              const buffer = await entry.arrayBuffer()
              const headers = new Headers({
                'Content-Type': entry.type || 'image/jpeg',
                'X-Original-Filename': encodeURIComponent(entry.name || `shared-${idx}.jpg`),
              })
              await cache.put(
                new Request(`/_shared_file_${idx}`),
                new Response(buffer, { headers }),
              )
              idx++
            }
          }
        } catch {
          // Proceed to route even if share payload could not be parsed
        }
        return Response.redirect('/share-target?shared=1', 303)
      })(),
    )
  }
})
