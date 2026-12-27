/* ============================================================
   sw.js — الـ Service Worker (اللي بيخلي الموقع يشتغل من غير نت)
   ------------------------------------------------------------
   بيعمل حاجتين:
   1) أول ما الموقع يفتح، بيحفظ ملفاته (HTML و CSS و JS والأيقونات)
      في الكاش بتاع المتصفح.
   2) بعد كده لو النت قطع، بيرجّع الملفات المحفوظة دي بدل صفحة الخطأ،
      فالموقع بيفتح عادي — بس المواقيت نفسها محتاجة نت لأنها من API.

   ملاحظة: الملف ده بيشتغل بس على HTTPS أو localhost.
   ============================================================ */

const CACHE_NAME = 'prayer-times-v3';

// ملفات الموقع الأساسية اللي بنحفظها من الأول
const SHELL_FILES = [
  './',
  'index.html',
  'style.css',
  'cities.js',
  'lock.js',
  'app.js',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png'
];

// ---------- 1) التثبيت: نحفظ ملفات الموقع ----------
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL_FILES); })
      .then(function () { return self.skipWaiting(); }) // نشتغل على طول من غير ما نستنى
  );
});

// ---------- 2) التنشيط: نمسح أي كاش قديم ----------
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_NAME) return caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

// ---------- 3) أي طلب خارج: نجيب من الكاش أو من النت ----------
self.addEventListener('fetch', function (event) {
  const request = event.request;

  if (request.method !== 'GET') return; // بنتعامل مع GET بس

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // الـ API والخطوط بتعدي عادي

  // فتح صفحة: نجرب النت الأول (عشان أي تحديث يظهر)، ولو مفيش نت نرجّع الصفحة المحفوظة
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match('index.html');
      })
    );
    return;
  }

  // باقي الملفات: الكاش أسرع، وفي نفس الوقت بنحدّث النسخة في الخلفية
  event.respondWith(
    caches.match(request).then(function (cached) {
      const fresh = fetch(request).then(function (response) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(request, copy); });
        return response;
      }).catch(function () { return cached; });

      return cached || fresh;
    })
  );
});
