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
  <p>تحتاج لوحة الإدارة إلى الإنترنت لعرض الطلبات الحالية. تحقق من الاتصال ثم حاول مرة أخرى.</p>
  <button type="button">حاول مرة أخرى</button>
</main>
<script>
  try {
    if (localStorage.getItem('theme') === 'dark') document.documentElement.className = 'dark'
    if ((localStorage.getItem('locale') || '').replaceAll('"', '') === 'en') {
      document.documentElement.lang = 'en'
      document.documentElement.dir = 'ltr'
      document.querySelector('h1').textContent = 'No internet connection'
      document.querySelector('p').textContent = 'The admin needs the internet to show current orders. Check your connection, then try again.'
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
  if (event.request.mode !== 'navigate' || !/^\/admin(\/|$)/.test(new URL(event.request.url).pathname)) return
  event.respondWith(fetch(event.request).catch(() =>
    new Response(offlinePage, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })))
})
