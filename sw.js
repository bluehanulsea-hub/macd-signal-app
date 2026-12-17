'use strict';
const CACHE = 'macd-shell-v15';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'charts.js', 'screens.js', 'paper.js', 'manifest.webmanifest', 'icon-192.png', 'icon-up.png', 'icon-down.png',
  'badge-up.png', 'badge-down.png', 'badge-chart.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 화면 파일은 새것을 먼저 받고, 오프라인일 때만 저장본을 쓴다. 시트 데이터 요청(POST)은 건드리지 않는다.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' })   // 브라우저에 남은 옛 파일을 쓰지 않는다
    .then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })
    .catch(() => caches.match(e.request)));
});

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* 내용 없는 푸시 */ }
  // 제목·본문·tag·icon·badge는 알림 데이터를 그대로 쓴다. icon은 앱 폴더의 png 파일 이름만 받는다 (다른 주소는 무시).
  const png = (name, fallback) => /^[\w-]+\.png$/.test(name || '') ? name : fallback;
  const icon = png(m.icon, 'icon-192.png');
  // badge(상태 표시줄)는 투명 배경 위 흰 모양만 보이므로 icon과 다른 전용 그림을 쓴다. 지정이 없으면 막대 3개 차트.
  const badge = png(m.badge, 'badge-chart.png');
  const options = {
    body: m.body || '눌러서 확인하세요 · 투자 참고용',
    silent: !!m.silent,
    icon,
    badge,
  };
  if (m.tag) { options.tag = m.tag; options.renotify = !m.silent; }   // 같은 tag는 갱신하되, 소리 알림이면 다시 알린다
  e.waitUntil(self.registration.showNotification(m.title || 'MACD 신호', options));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow('./#signals');
  }));
});
