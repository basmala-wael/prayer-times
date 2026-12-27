/* ============================================================
   app.js — منطق صفحة مواقيت الصلاة
   ------------------------------------------------------------
   الفكرة باختصار:
   1) بنجيب مواقيت النهاردة وبكرة من API.
   2) بنحوّل أوقات الصلوات لتواريخ حقيقية (Date).
   3) بنعرف الصلاة القادمة، وبنحسب كام باقي عليها.
   4) كل ثانية بنحدّث العدّاد والدايرة.
   ============================================================ */

// ---------- 1) ثوابت ----------

const STORAGE_KEY = 'prayer-city-id'; // المفتاح اللي بنحفظ بيه المدينة في المتصفح

// أسماء الصلوات اللي بنعرضها بالترتيب
const PRAYERS = [
  { key: 'Fajr',    label: 'الفجر' },
  { key: 'Sunrise', label: 'الشروق', notPrayer: true }, // الشروق مش صلاة، بس مفيد
  { key: 'Dhuhr',   label: 'الظهر' },
  { key: 'Asr',     label: 'العصر' },
  { key: 'Maghrib', label: 'المغرب' },
  { key: 'Isha',    label: 'العشاء' }
];

// الصلوات الخمس بس (من غير الشروق) — دول اللي بندور فيهم على الصلاة القادمة
const PRAYER_KEYS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

const LABELS = {
  Fajr: 'الفجر',
  Dhuhr: 'الظهر',
  Asr: 'العصر',
  Maghrib: 'المغرب',
  Isha: 'العشاء'
};

// إعدادات دايرة العدّاد (SVG)
const RING_RADIUS = 108;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS; // طول محيط الدايرة

// أسماء الأيام والشهور بالعربي
const WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

// ---------- 2) حالة التطبيق ----------
// state = كل حاجة الصفحة محتاجاها عشان ترسم نفسها

const state = {
  city: null,      // المدينة المختارة
  today: null,     // رد الـ API لليوم
  tomorrow: null,  // رد الـ API لبكرة
  schedule: null,  // { todayTimes, next, prev } بعد الحساب
  loading: true,
  error: null
};

// ---------- 3) عناصر الصفحة ----------

const el = {
  hero: document.getElementById('hero'),
  prayers: document.getElementById('prayersCard'),
  cityBtn: document.getElementById('cityBtn'),
  cityName: document.getElementById('cityName'),
  sheet: document.getElementById('citySheet'),
  backdrop: document.getElementById('sheetBackdrop'),
  sheetClose: document.getElementById('sheetClose'),
  citySearch: document.getElementById('citySearch'),
  cityList: document.getElementById('cityList')
};

// ---------- 4) المدينة المحفوظة ----------

function readSavedCityId() {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    return null; // بعض المتصفحات بتمنع التخزين
  }
}

function saveCityId(id) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch (e) {
    // مش مشكلة: المدينة هتشتغل، بس مش هتتذكر بعد ما نقفل الصفحة
  }
}

function findCity(id) {
  return CITIES.find(function (c) { return c.id === id; }) ||
         CITIES.find(function (c) { return c.id === DEFAULT_CITY_ID; });
}

// ---------- 5) الاتصال بالـ API ----------

// الـ API بياخد التاريخ بصيغة DD-MM-YYYY
function apiDate(date) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return d + '-' + m + '-' + date.getFullYear();
}

async function fetchDay(city, date) {
  const url = 'https://api.aladhan.com/v1/timings/' + apiDate(date) +
    '?latitude=' + city.lat +
    '&longitude=' + city.lng +
    '&method=' + city.method +
    '&timezonestring=Africa/Cairo';

  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);

  const json = await res.json();
  if (!json || json.code !== 200 || !json.data) throw new Error('بيانات غير متوقعة');

  return json.data; // فيه timings و date (هجري وميلادي)
}

// ---------- 6) تحويل الأوقات ----------

// "05:17" + تاريخ اليوم = تاريخ كامل نقدر نقارنه بـ new Date()
function timeToDate(hhmm, baseDate) {
  const parts = hhmm.split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  return new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), h, m, 0, 0);
}

// 05:17 → 5:17 ص
function to12Hour(hhmm) {
  const parts = hhmm.split(':');
  const h = Number(parts[0]);
  const m = parts[1];
  const suffix = h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + ':' + m + ' ' + suffix;
}

// عدد المللي ثانية → 02:14:33
function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

// شيل التشكيل من النص العربي (زي "رَجَب" → "رجب")
function stripTashkeel(text) {
  return text.replace(/[\u064B-\u0652]/g, '');
}

// ---------- 7) الحساب: الصلاة القادمة ----------

function computeSchedule() {
  if (!state.today || !state.tomorrow) {
    state.schedule = null;
    return;
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  // كل صلاة من الخمس مع وقتها كتاريخ
  const todayTimes = PRAYER_KEYS.map(function (key) {
    return {
      key: key,
      label: LABELS[key],
      time: timeToDate(state.today.timings[key], todayStart)
    };
  });

  // أول صلاة وقتها لسه مجاش
  const nextToday = todayTimes.find(function (p) { return p.time.getTime() > now.getTime(); });

  let next;
  let prev;

  if (nextToday) {
    const i = todayTimes.indexOf(nextToday);
    next = nextToday;
    // قبلها إيه؟ لو الفجر، مفيش صلاة قبلها النهاردة → بنبدأ من نص الليل
    prev = i > 0 ? todayTimes[i - 1] : { key: 'midnight', label: 'منتصف الليل', time: todayStart };
  } else {
    // بعد العشاء → الصلاة القادمة هي فجر بكرة
    next = { key: 'Fajr', label: LABELS.Fajr, time: timeToDate(state.tomorrow.timings.Fajr, tomorrowStart), isTomorrow: true };
    prev = todayTimes[todayTimes.length - 1];
  }

  state.schedule = { todayTimes: todayTimes, next: next, prev: prev };
}

// ---------- 8) الرسم على الصفحة ----------

function render() {
  renderHero();
  renderPrayers();
  el.cityName.textContent = state.city.name;
}

function renderHero() {
  el.hero.setAttribute('aria-busy', state.loading ? 'true' : 'false');

  // حالة التحميل
  if (state.loading) {
    el.hero.innerHTML =
      '<p class="hero-eyebrow">الصلاة القادمة</p>' +
      '<div class="skel skel-name"></div>' +
      '<div class="skel skel-ring"></div>' +
      '<div class="skel skel-line"></div>';
    return;
  }

  // حالة الخطأ
  if (state.error || !state.schedule) {
    el.hero.innerHTML =
      '<div class="state">' +
        '<svg class="state-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M17 18H7a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17.4 9.1 4.5 4.5 0 0 1 17 18Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>' +
          '<path d="m9 12 6 6m0-6-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
        '</svg>' +
        '<h2>مش قادرين نجيب المواقيت</h2>' +
        '<p>' + (state.error || 'حصلت مشكلة غير متوقعة.') + ' اتأكدي من الإنترنت وجربي تاني.</p>' +
        '<button class="retry" id="retryBtn" type="button">جربي تاني</button>' +
      '</div>';

    const retry = document.getElementById('retryBtn');
    if (retry) retry.addEventListener('click', load);
    return;
  }

  // الحالة العادية
  const next = state.schedule.next;
  const gregorian = new Date();
  const gregorianText = WEEKDAYS[gregorian.getDay()] + ' ' + gregorian.getDate() + ' ' + MONTHS[gregorian.getMonth()] + ' ' + gregorian.getFullYear();
  const hijri = state.today.date.hijri;
  const hijriText = hijri.day + ' ' + stripTashkeel(hijri.month.ar) + ' ' + hijri.year + ' هـ';

  el.hero.innerHTML =
    '<p class="hero-eyebrow">الصلاة القادمة' + (next.isTomorrow ? ' <span class="badge">بكرة</span>' : '') + '</p>' +
    '<h1 class="hero-name">' + next.label + '</h1>' +
    '<p class="hero-time">' + to12Hour(state.today.timings[next.key] || state.tomorrow.timings[next.key]) + '</p>' +
    '<div class="ring-wrap">' +
      '<svg class="ring" viewBox="0 0 240 240" aria-hidden="true">' +
        '<defs><linearGradient id="ringGold" x1="0" y1="0" x2="1" y2="1">' +
          '<stop offset="0%" stop-color="#f3d9a4"/><stop offset="100%" stop-color="#c99a4e"/>' +
        '</linearGradient></defs>' +
        '<circle class="ring-track" cx="120" cy="120" r="' + RING_RADIUS + '"></circle>' +
        '<circle class="ring-progress" id="ringProgress" cx="120" cy="120" r="' + RING_RADIUS + '" stroke="url(#ringGold)"></circle>' +
      '</svg>' +
      '<div class="ring-inner">' +
        '<span class="countdown-label">متبقي</span>' +
        '<span class="countdown" id="countdown" role="timer">--:--:--</span>' +
      '</div>' +
    '</div>' +
    '<div class="hero-dates">' +
      '<p class="hero-hijri">' + hijriText + '</p>' +
      '<p class="hero-greg">' + gregorianText + '</p>' +
    '</div>';

  updateCountdown(); // نحط أول قيمة في العدّاد على طول
}

function renderPrayers() {
  // في حالة الخطأ مش بنعرض كارت فاضي
  el.prayers.hidden = Boolean(state.error) && !state.loading;

  if (state.loading) {
    el.prayers.innerHTML =
      '<div class="skel skel-row"></div><div class="skel skel-row"></div>' +
      '<div class="skel skel-row"></div><div class="skel skel-row"></div>' +
      '<div class="skel skel-row"></div><div class="skel skel-row"></div>';
    return;
  }

  if (state.error || !state.schedule || !state.today) {
    el.prayers.innerHTML = '';
    return;
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nextKey = state.schedule.next.isTomorrow ? null : state.schedule.next.key;

  const rows = PRAYERS.map(function (p) {
    const time = state.today.timings[p.key];
    const isNext = p.key === nextKey;
    const isPast = timeToDate(time, todayStart).getTime() < now.getTime();

    let cls = 'prayer';
    if (isNext) cls += ' is-next';
    else if (isPast) cls += ' is-past';
    if (p.notPrayer) cls += ' is-sunrise';

    return '<li class="' + cls + '">' +
      '<span class="p-name">' + p.label + '</span>' +
      '<span class="p-time">' + to12Hour(time) + '</span>' +
    '</li>';
  }).join('');

  el.prayers.innerHTML = '<h2 class="prayers-title">مواقيت اليوم</h2>' +
    '<ul class="prayer-list">' + rows + '</ul>';
}

// معلومات الصلاة بشكل جاهز للعرض في شاشة القفل (اسم + وقت بصيغة ١٢ ساعة)
function prayerInfo(prayer) {
  if (!prayer) return null;
  const raw = (state.today && state.today.timings[prayer.key]) ||
              (state.tomorrow && state.tomorrow.timings[prayer.key]) || '';
  return {
    key: prayer.key,
    label: prayer.label,
    timeText: raw ? to12Hour(raw) : '',
    at: prayer.time ? prayer.time.getTime() : 0
  };
}

// ---------- 9) العدّاد ----------

function updateCountdown() {
  const schedule = state.schedule;
  if (!schedule) return;

  const countdown = document.getElementById('countdown');
  const ring = document.getElementById('ringProgress');
  if (!countdown || !ring) return;

  const now = Date.now();
  const nextTime = schedule.next.time.getTime();
  const left = nextTime - now;

  // الصلاة دخلت؟ نفتح شاشة القفل الأول، وبعدين نعيد تحميل اليوم ونحسب من جديد
  if (left <= 0) {
    if (window.PrayerLock) PrayerLock.onPrayerReached(prayerInfo(schedule.next));
    load();
    return;
  }

  countdown.textContent = formatDuration(left);

  // نسبة اللي عدّ من الوقت بين الصلاة اللي فاتت واللي جاية
  const total = nextTime - schedule.prev.time.getTime();
  const progress = total > 0 ? Math.min(1, Math.max(0, 1 - left / total)) : 0;
  ring.style.strokeDasharray = String(RING_LENGTH);
  ring.style.strokeDashoffset = String(RING_LENGTH * (1 - progress));
}

let tickId = null;

function startTicking() {
  if (tickId) clearInterval(tickId);
  tickId = setInterval(updateCountdown, 1000);
}

// ---------- 10) التحميل ----------

async function load() {
  state.loading = true;
  state.error = null;
  render();

  try {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    // الطلبين مع بعض في نفس الوقت (أسرع من واحد ورا التاني)
    const results = await Promise.all([
      fetchDay(state.city, now),
      fetchDay(state.city, tomorrow)
    ]);

    state.today = results[0];
    state.tomorrow = results[1];
    state.error = null;
  } catch (err) {
    state.today = null;
    state.tomorrow = null;
    state.error = 'مفيش اتصال بالبيانات.';
  }

  state.loading = false;
  computeSchedule();
  render();
  startTicking();

  // نبلّغ شاشة القفل: الصلاة القادمة، وهل صلاة لسه داخلة دلوقتي؟
  if (window.PrayerLock) {
    PrayerLock.afterLoad({
      next: prayerInfo(state.schedule && state.schedule.next),
      prev: prayerInfo(state.schedule && state.schedule.prev)
    });
  }
}

// ---------- 11) نافذة اختيار المدينة ----------

function renderCityList(filter) {
  const query = (filter || '').trim();
  const items = CITIES.filter(function (c) { return c.name.indexOf(query) !== -1; });

  if (items.length === 0) {
    el.cityList.innerHTML = '<li class="city-empty">مفيش مدينة بالاسم ده في اللستة</li>';
    return;
  }

  el.cityList.innerHTML = items.map(function (c) {
    const current = c.id === state.city.id;
    return '<li>' +
      '<button type="button" class="city-item' + (current ? ' is-current' : '') + '" data-city="' + c.id + '">' +
        '<span>' + c.name + '</span>' +
        (current ? '<span class="city-check">✓</span>' : '') +
      '</button>' +
    '</li>';
  }).join('');
}

function openSheet() {
  el.sheet.hidden = false;
  el.backdrop.hidden = false;
  document.body.classList.add('sheet-open');
  el.citySearch.value = '';
  renderCityList('');
  el.citySearch.focus();
}

function closeSheet() {
  el.sheet.hidden = true;
  el.backdrop.hidden = true;
  document.body.classList.remove('sheet-open');
}

function chooseCity(id) {
  const city = findCity(id);
  if (!city) return;

  state.city = city;
  saveCityId(city.id); // نحفظ الاختيار عشان يفضل موجود لما تفتح الصفحة تاني
  document.dispatchEvent(new CustomEvent('prayer-city-changed')); // نبلّغ شاشة الإشعارات
  closeSheet();
  el.cityName.textContent = city.name;
  load();
}

// ---------- 12) الأحداث ----------

function bindEvents() {
  el.cityBtn.addEventListener('click', openSheet);
  el.sheetClose.addEventListener('click', closeSheet);
  el.backdrop.addEventListener('click', closeSheet);

  // البحث جوه اللستة
  el.citySearch.addEventListener('input', function () {
    renderCityList(el.citySearch.value);
  });

  // اختيار مدينة (مستمع واحد على القايمة كلها)
  el.cityList.addEventListener('click', function (event) {
    const button = event.target.closest('[data-city]');
    if (button) chooseCity(button.dataset.city);
  });

  // زرار Esc يقفل النافذة
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !el.sheet.hidden) closeSheet();
  });

  // لو رجعت للصفحة بعد فترة، نحدّث المواقيت
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.today) load();
  });
}

// ---------- 13) البداية ----------

function init() {
  state.city = findCity(readSavedCityId());
  el.cityName.textContent = state.city.name;
  bindEvents();
  renderCityList('');
  load();
}

init();

// ---------- 14) تشغيل الـ Service Worker ----------
// ده اللي بيخلي الموقع يفتح من غير نت، ويسمح بتثبيته على الشاشة الرئيسية.
// بيشتغل بس على HTTPS (زي GitHub Pages) أو localhost.

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('sw.js').catch(function () {
      // لو التسجيل فشل، الموقع بيفضل شغال عادي على النت
    });
  });
}
