// Registered for /admin only. It stores nothing: every request goes to the network,
// and this page appears when a navigation cannot reach the server.
const offlinePage = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Al Bahar Admin</title>
<style>
  :root { color-scheme: light; --bg: #fff; --ink: #1c1a18; --muted: #605a53; --button: #7a4e2d; }
  .dark { color-scheme: dark; --bg: #1a1816; --ink: #ede8e0; --muted: #b8b0a8; --button: #8b5e3c; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: var(--bg); color: var(--ink);
    font: 16px/1.6 'Noto Naskh Arabic', Inter, system-ui, sans-serif; }
  main { box-sizing: border-box; width: 100%; max-width: 26rem; padding: 24px; }
  h1 { margin: 0 0 8px; font-size: 24px; line-height: 1.4; }
  p { margin: 0 0 24px; color: var(--muted); }
  button { min-height: 48px; padding: 12px 32px; border: 0; border-radius: 10px; background: var(--button); color: #fff; font: inherit; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
</style>
</head>
<body>
<main>
  <h1>لا يوجد اتصال بالإنترنت</h1>
  <p>ستفتح لوحة الإدارة تلقائيًا عند عودة الاتصال.</p>
  <button type="button">حاول مرة أخرى</button>
</main>
<script>
  try {
    if (localStorage.getItem('theme') === 'dark') document.documentElement.className = 'dark'
    if ((localStorage.getItem('locale') || '').replaceAll('"', '') === 'en') {
      document.documentElement.lang = 'en'
      document.documentElement.dir = 'ltr'
      document.querySelector('h1').textContent = 'No internet connection'
      document.querySelector('p').textContent = 'Al Bahar Admin will reopen automatically when you reconnect.'
      document.querySelector('button').textContent = 'Try again'
    }
  } catch { /* Storage is optional. Keep the Arabic page. */ }
  document.querySelector('button').onclick = () => location.reload()
  // The online event can arrive before the network works, so wait for the server to answer.
  setInterval(() => {
    fetch(location.href, { method: 'HEAD', cache: 'no-store' }).then(response => { if (response.ok) location.reload() }, () => {})
  }, 3000)
</script>
</body>
</html>`

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  // The scope is a prefix, so it also matches shop addresses such as /administer.
  if (event.request.mode !== 'navigate' || !/^\/admin(\/|$)/i.test(new URL(event.request.url).pathname)) return
  event.respondWith(fetch(event.request).catch(() =>
    new Response(offlinePage, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })))
})

// Store notifications. The server sends only a title, a short line and an admin address, and nothing is saved here.
const adminAddress = url => {
  try {
    const target = new URL(url, self.location.origin)
    return target.origin === self.location.origin && /^\/admin(\/|$)/i.test(target.pathname) ? target.pathname + target.search : '/admin'
  } catch { return '/admin' }
}

self.addEventListener('push', event => {
  let data = {}
  try { data = event.data?.json() ?? {} } catch { /* Show the plain notification below. */ }
  const arabic = data.locale !== 'en'
  event.waitUntil(self.registration.showNotification(String(data.title || (arabic ? 'إشعار من المتجر' : 'Store notification')), {
    body: typeof data.body === 'string' ? data.body : '',
    lang: arabic ? 'ar' : 'en',
    dir: arabic ? 'rtl' : 'ltr',
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    icon: '/admin-app/icon-192.png',
    data: { url: adminAddress(data.url) },
  }))
})

// Counts tapped order notifications. A suspended admin can answer an older one last.
let newestOrder = 0

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = adminAddress(event.notification.data?.url)
  // A wallet alert has nothing more to show, so it only brings an open admin to the front.
  const order = new URL(url, self.location.origin).searchParams.has('order') && ++newestOrder
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const admins = open.filter(client => /^\/admin(\/|$)/i.test(new URL(client.url).pathname))
    // On a phone, a new window can replace the open admin and lose what staff entered. Only a closed admin needs one.
    if (!admins.length) return self.clients.openWindow(url)
    const answers = admins.map(client => new Promise(resolve => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => resolve({ client, port: port1 })
      client.postMessage({ type: 'open-notification' }, [port2])
    }))
    const wait = time => new Promise(resolve => { setTimeout(resolve, time) })
    let admin = await Promise.race([...answers, wait(700)])
    // A browser allows focus only shortly after the tap. A suspended admin answers once it is in front.
    // The offline page and a page that is still loading do not answer, so they only come to the front.
    const focused = (admin?.client ?? admins[0]).focus().catch(() => {})
    admin ??= await Promise.race([answers[0], wait(10000)])
    // The page opens the order only when staff ask for it, so they keep what they have entered.
    if (order && order === newestOrder) admin?.port.postMessage(url)
    await focused
  })())
})
