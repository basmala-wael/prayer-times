/* ============================================================
   notify.mjs — بيبعت إشعار الصلاة في ميعادها بالظبط
   ------------------------------------------------------------
   بيشتغل من GitHub Actions كل ساعة:
   1) بيقرا الاشتراكات من Google Apps Script.
   2) بيجيب مواقيت النهاردة من Aladhan API (نفس الطريقة اللي الموقع بيستخدمها).
   3) بيحسب الصلاة الجاية. لو بعيدة أكتر من ~5 ساعات، بيخرج ويسيب
      التشغيل اللي بعده يلحقها (عشان مفيش Job يفضل شغال أكتر من ٦ ساعات).
   4) لو قريبة، بينام لحد دقيقتها وبعدين يبعت الإشعار.
   ============================================================ */

import webpush from 'web-push';

const VAPID_PUBLIC = process.env.VAPID_PUBLIC || '';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:basmalaw95@gmail.com';
const LIST_URL = process.env.LIST_URL || '';
const TEST = String(process.env.TEST || '').toLowerCase() === 'true';

const MAX_WAIT_MS = 5.4 * 60 * 60 * 1000; // أقصى مدة نستنى فيها جوه التشغيل الواحد
const SEND_LEAD_MS = 3000;                // نبدأ الإرسال قبل الدقيقة بشوية
const GRACE_MS = 150 * 1000;              // لو الصلاة فاتت من دقيقتين ونص، نعتبرها خلصت

const PRAYERS = [
  { key: 'Fajr', label: 'الفجر' },
  { key: 'Dhuhr', label: 'الظهر' },
  { key: 'Asr', label: 'العصر' },
  { key: 'Maghrib', label: 'المغرب' },
  { key: 'Isha', label: 'العشاء' }
];

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function tzOffsetMs(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const p = dtf.formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});
  const hour = p.hour === '24' ? 0 : Number(p.hour);
  const asUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), hour, Number(p.minute), Number(p.second));
  return asUTC - date.getTime();
}

function zonedToUtc(dateStr, timeStr, tz) {
  const guess = new Date(`${dateStr}T${timeStr}:00Z`);
  const off1 = tzOffsetMs(guess, tz);
  let d = new Date(guess.getTime() - off1);
  const off2 = tzOffsetMs(d, tz);
  if (off2 !== off1) d = new Date(guess.getTime() - off2);
  return d;
}

function localDateString(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  return dtf.format(date); // YYYY-MM-DD
}

function arabicTime(date, tz) {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true
  }).format(date);
}

async function fetchTimings(subs, dateStr) {
  const url = 'https://api.aladhan.com/v1/timings/' + dateStr +
    '?latitude=' + subs.lat + '&longitude=' + subs.lng + '&method=' + subs.method;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'prayer-times-push/1.0' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (!json || !json.data || !json.data.timings) throw new Error('bad payload');
      return json.data.timings;
    } catch (err) {
      log('aladhan attempt', attempt, 'failed:', String(err && err.message || err));
      if (attempt < 3) await new Promise(r => setTimeout(r, 4000 * attempt));
    }
  }
  return null;
}

function parseHHMM(value) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return String(m[1]).padStart(2, '0') + ':' + m[2];
}

async function nextPrayerFor(sub, now) {
  const tz = sub.tz || 'Africa/Cairo';
  const today = localDateString(now, tz);
  const tomorrow = localDateString(new Date(now.getTime() + 24 * 3600 * 1000), tz);

  const todayTimings = await fetchTimings(sub, today);
  if (!todayTimings) return null;

  const candidates = [];
  for (const prayer of PRAYERS) {
    const hhmm = parseHHMM(todayTimings[prayer.key]);
    if (!hhmm) continue;
    candidates.push({ key: prayer.key, label: prayer.label, at: zonedToUtc(today, hhmm, tz), tz });
  }

  // فجر بكرة، عشان لو النهاردة خلص
  const tomorrowTimings = await fetchTimings(sub, tomorrow);
  if (tomorrowTimings) {
    const hhmm = parseHHMM(tomorrowTimings.Fajr);
    if (hhmm) candidates.push({ key: 'Fajr', label: 'الفجر', at: zonedToUtc(tomorrow, hhmm, tz), tz });
  }

  candidates.sort((a, b) => a.at - b.at);
  return candidates.find(c => c.at.getTime() >= now.getTime() - GRACE_MS) || null;
}

async function loadSubs() {
  if (!LIST_URL) throw new Error('LIST_URL is not set');
  const res = await fetch(LIST_URL, { headers: { 'user-agent': 'prayer-times-push/1.0' } });
  if (!res.ok) throw new Error('list HTTP ' + res.status);
  const json = await res.json();
  if (!json || !json.ok) throw new Error('list failed: ' + JSON.stringify(json));
  return json.subs || [];
}

async function dropSub(endpoint) {
  try {
    const url = LIST_URL.replace('action=list', 'action=remove') + '&endpoint=' + encodeURIComponent(endpoint);
    await fetch(url, { headers: { 'user-agent': 'prayer-times-push/1.0' } });
  } catch (err) {
    log('could not drop dead subscription:', String(err && err.message || err));
  }
}

async function sendTo(subs, payload) {
  let sent = 0;
  for (const sub of subs) {
    const pushSubscription = { endpoint: sub.endpoint, keys: sub.keys };
    try {
      await webpush.sendNotification(pushSubscription, JSON.stringify(payload), { TTL: 3600, urgency: 'high' });
      sent++;
      log('sent to', sub.city || '?', 'ok');
    } catch (err) {
      const code = err && err.statusCode;
      log('send failed', code || '', String(err && err.message || err));
      if (code === 404 || code === 410) await dropSub(sub.endpoint);
    }
  }
  return sent;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) throw new Error('VAPID keys are missing');
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

  const subs = await loadSubs();
  log('subscriptions:', subs.length);
  if (!subs.length) return;

  if (TEST) {
    const sent = await sendTo(subs, {
      title: 'تجربة إشعار 🕌',
      body: 'لو الإشعار ده وصل، يبقى كل حاجة شغالة.',
      tag: 'prayer-test',
      url: './'
    });
    log('test push sent to', sent, 'device(s)');
    return;
  }

  const now = new Date();

  // نجمع الصلاة الجاية لكل مجموعة (مدينة/إحداثيات)
  const groups = new Map();
  for (const sub of subs) {
    const key = [sub.lat, sub.lng, sub.method, sub.tz].join('|');
    if (!groups.has(key)) groups.set(key, { sample: sub, subs: [] });
    groups.get(key).subs.push(sub);
  }

  const upcoming = [];
  for (const group of groups.values()) {
    const next = await nextPrayerFor(group.sample, now);
    if (!next) {
      log('no upcoming prayer for', group.sample.city || '?');
      continue;
    }
    upcoming.push({ next, subs: group.subs });
    log('next for', group.sample.city || '?', 'is', next.label, 'at', next.at.toISOString(), '(', arabicTime(next.at, next.tz), ')');
  }

  if (!upcoming.length) {
    // مفيش صلاة جاية (غالبًا Aladhan بيرجع فشل). لو خرجنا فورًا، التشغيل اللي
    // بعده هيبدأ في نفس اللحظة ونعمل حلقة تشغيلات كل ~30 ثانية. فبناخد فاصل.
    log('no upcoming prayer at all; backing off 5 minutes before handing over');
    await sleep(5 * 60 * 1000);
    return;
  }
  upcoming.sort((a, b) => a.next.at - b.next.at);

  const first = upcoming[0];
  const waitMs = first.next.at.getTime() - Date.now();

  if (waitMs > MAX_WAIT_MS) {
    // الصلاة الجاية بعيدة أكتر من أقصى مدة مسموحة للتشغيل الواحد.
    // بنستنى أقصى مدة مسموحة وبعدين بنسلّم الشغل للتشغيل اللي بعده
    // (السلسلة بتبدأه لوحده)، بدل ما نخرج فورًا ونعمل لوب تشغيلات فاضي.
    log('next prayer is', Math.round(waitMs / 60000), 'minutes away; sleeping', Math.round(MAX_WAIT_MS / 60000), 'minutes then handing over');
    await sleep(MAX_WAIT_MS);
    return;
  }

  if (waitMs > SEND_LEAD_MS) {
    log('sleeping', Math.round(waitMs / 1000), 'seconds');
    await sleep(waitMs - SEND_LEAD_MS);
  }

  // ابعت لكل مجموعة ميعادها في نفس الدقيقة
  const targetTime = first.next.at.getTime();
  for (const item of upcoming) {
    if (Math.abs(item.next.at.getTime() - targetTime) > 90 * 1000) continue;
    const sent = await sendTo(item.subs, {
      title: 'حان وقت الصلاة',
      body: item.next.label + ' — ' + arabicTime(item.next.at, item.next.tz),
      tag: 'prayer-' + item.next.key + '-' + localDateString(item.next.at, item.next.tz),
      url: './'
    });
    log('prayer', item.next.label, 'sent to', sent, 'device(s)');
  }

  // بنستنى لحد ما نافذة السماح تقفل قبل ما نخرج: التشغيل اللي بعده بيتطلب
  // من خطوة chain next run بعد ما نخلص، فلو خرجنا فورًا بيلاقي نفس الصلاة
  // لسه جوه الـGRACE ويبعتها تاني — وده كان بيعمل 6-7 إشعارات متطابقة
  // وموجة تشغيلات كل صلاة.
  const holdMs = GRACE_MS + 30000;
  log('holding', Math.round(holdMs / 1000), 'seconds so the next run starts past the grace window');
  await sleep(holdMs);
}

main().catch(err => {
  console.error('FAILED:', err && err.stack || err);
  process.exit(1);
});
