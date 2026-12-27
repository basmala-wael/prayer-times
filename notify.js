/* ============================================================
   notify.js — إشعارات مواقيت الصلاة
   ------------------------------------------------------------
   الفكرة:
   1) المستخدم بيدوس زرار "نبّهيني وقت الصلاة" (لازم دوسة منه،
      الآيفون مش بيسمح بطلب إذن الإشعارات من غير دوسة).
   2) بنسأله الإذن، وبنسجل الجهاز في خدمة Push المتاحة في المتصفح.
   3) بنبعت الاشتراك (مع إحداثيات المدينة) لخدمة التخزين بتاعتنا.
   4) GitHub Actions بيقرا الاشتراكات، بيحسب ميعاد الصلاة،
      وبيبعت الإشعار في دقيقته.
   ============================================================ */

(function () {
  'use strict';

  // ---------- 1) الإعدادات ----------

  var VAPID_PUBLIC = 'BH932lnM8GxGyfA15KA1R0Q7erLHCzL9Ui3WJeJCdhmfk2uSclNv-s70nXOhXLuw6y93iZ4R6xw-f678DDopSfM';
  var API_URL = 'https://script.google.com/macros/s/AKfycbxNA3DBD3jFhBqXYV5cvX1HvWQeBzM_ro_bPmZUtl6nVnm1-Edz76f79BnjiJqrDLc6aQ/exec'; // خدمة تخزين الاشتراكات (Apps Script)

  var wrap = document.getElementById('notifyWrap');
  var btn = document.getElementById('notifyBtn');
  var label = document.getElementById('notifyLabel');
  var note = document.getElementById('notifyNote');

  if (!wrap || !btn || !label || !note) return;
  if (!API_URL) return; // لسه مش مجهز؟ الزرار مش بيظهر

  var supported = ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
  if (!supported) return;

  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

  // ---------- 2) أدوات ----------

  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function currentCity() {
    var id = null;
    try { id = localStorage.getItem('prayer-city-id'); } catch (e) {}
    var list = (typeof CITIES !== 'undefined') ? CITIES : [];
    var city = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) city = list[i];
    if (!city) {
      var def = (typeof DEFAULT_CITY_ID !== 'undefined') ? DEFAULT_CITY_ID : 'mansoura';
      for (var j = 0; j < list.length; j++) if (list[j].id === def) city = list[j];
    }
    return city || { id: 'mansoura', name: 'المنصورة', lat: 31.0409, lng: 31.3785, method: 5 };
  }

  function tz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'; }
    catch (e) { return 'Africa/Cairo'; }
  }

  function post(body) {
    // no-cors + text/plain = طلب بسيط، بيتنفذ من غير مشاكل CORS
    return fetch(API_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
  }

  function sendSubscribe(subscription) {
    var city = currentCity();
    var json = subscription.toJSON ? subscription.toJSON() : subscription;
    return post({
      action: 'subscribe',
      endpoint: subscription.endpoint,
      keys: json.keys,
      lat: city.lat,
      lng: city.lng,
      method: city.method,
      city: city.id,
      tz: tz()
    });
  }

  // ---------- 3) الشكل ----------

  function setState(state) {
    wrap.hidden = false;
    btn.dataset.state = state;
    if (state === 'on') {
      label.textContent = 'الإشعارات شغالة';
      note.textContent = 'هنبعتلك إشعار في ميعاد كل صلاة. لو عايزة توقفيها، دوسي تاني.';
      note.hidden = false;
    } else if (state === 'off') {
      label.textContent = 'نبّهيني وقت الصلاة';
      note.textContent = '';
      note.hidden = true;
    } else if (state === 'busy') {
      label.textContent = 'بنجهّز…';
    } else if (state === 'error') {
      label.textContent = 'نبّهيني وقت الصلاة';
      note.textContent = 'معرفناش نفعّل الإشعارات. جرّبي تاني بعد شوية.';
      note.hidden = false;
    }
  }

  // ---------- 4) التسجيل ----------

  async function getRegistration() {
    if (navigator.serviceWorker.ready) {
      return await navigator.serviceWorker.ready;
    }
    return await navigator.serviceWorker.getRegistration();
  }

  async function enable() {
    setState('busy');
    try {
      var permission = Notification.permission;
      if (permission === 'default') {
        permission = await Notification.requestPermission();
      }
      if (permission !== 'granted') {
        setState('error');
        note.textContent = 'الإشعارات مرفوضة من إعدادات المتصفح. لو غيرتي رأيك، فعّليها من إعدادات الموقع.';
        note.hidden = false;
        return;
      }

      var reg = await getRegistration();
      if (!reg) throw new Error('no service worker');

      var existing = await reg.pushManager.getSubscription();
      var subscription = existing || await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC)
      });

      await sendSubscribe(subscription);
      setState('on');
    } catch (err) {
      setState('error');
    }
  }

  async function disable() {
    setState('busy');
    try {
      var reg = await getRegistration();
      var subscription = reg ? await reg.pushManager.getSubscription() : null;
      if (subscription) {
        await post({ action: 'unsubscribe', endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setState('off');
    } catch (err) {
      setState('off');
    }
  }

  // ---------- 5) الحالة وقت الفتح ----------

  async function refresh() {
    if (isIOS && !standalone) {
      wrap.hidden = false;
      btn.hidden = true;
      note.textContent = 'عشان الإشعارات تشتغل على الآيفون، ضيفي الموقع للشاشة الرئيسية الأول.';
      note.hidden = false;
      return;
    }
    btn.hidden = false;
    try {
      var reg = await getRegistration();
      var subscription = reg ? await reg.pushManager.getSubscription() : null;
      if (subscription && Notification.permission === 'granted') {
        setState('on');
        sendSubscribe(subscription).catch(function () {}); // تحديث المدينة لو اتغيرت
      } else {
        setState('off');
      }
    } catch (err) {
      setState('off');
    }
  }

  // ---------- 6) الأحداث ----------

  btn.addEventListener('click', function () {
    if (btn.dataset.state === 'on') disable();
    else enable();
  });

  // لو غيرت المدينة، بنحدّث الاشتراك بالمدينة الجديدة
  document.addEventListener('prayer-city-changed', function () {
    if (btn.dataset.state !== 'on') return;
    getRegistration().then(function (reg) {
      if (!reg) return;
      reg.pushManager.getSubscription().then(function (subscription) {
        if (subscription) sendSubscribe(subscription).catch(function () {});
      });
    }).catch(function () {});
  });

  refresh();
})();
