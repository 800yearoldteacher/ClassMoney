// ClassMoney 서비스 워커: 홈 화면 설치(앱처럼 띄우기)와 화면 파일 보관용입니다.
// 항상 인터넷에서 먼저 받아 오고(최신 버전 우선), 연결이 끊겼을 때만 보관본을 씁니다.
// 학급 데이터(Firestore)는 여기서 다루지 않습니다.
const CACHE = 'classmoney-shell-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase·Google 요청은 건드리지 않음
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = (await caches.match(req)) || (req.mode === 'navigate' ? await caches.match('./') : undefined);
        return hit || Response.error();
      }),
  );
});
