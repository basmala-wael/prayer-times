/* ============================================================
   lock.js — شاشة القفل وقت الصلاة
   ------------------------------------------------------------
   الفكرة في 3 خطوات:
   1) لما ميعاد صلاة يوصل، بنغطي الصفحة كلها بشاشة فيها اسم الصلاة ووقتها.
   2) بنفتح الكاميرا الخلفية بـ getUserMedia، ولما تدوس "صوّري المصلية"
      بنرسم صورة من الفيديو على canvas ونعرضها ثانية، وبعدها الشاشة تتفتح.
   3) الشاشة مش بتتفتح غير لما الصورة تتاخد. مفيش زرار إغلاق، ومفيش تخطي،
      ومفيش رسالة بديلة. لو الكاميرا مش متاحة بنحاول نفتحها تاني لوحدنا
      كل شوية، لحد ما تشتغل ونقدروا نصور.

   ملاحظة: المتصفح بيفتح الكاميرا بس على HTTPS أو localhost.
   ============================================================ */

(function () {
  'use strict';

  // ---------- 1) عناصر الشاشة ----------

  const screenEl = document.getElementById('lockScreen');
  if (!screenEl) return; // الشاشة مش موجودة في الصفحة؟ مفيش حاجة نعملها

  const el = {
    eyebrow: document.getElementById('lockEyebrow'),
    title: document.getElementById('lockTitle'),
    time: document.getElementById('lockTime'),
    stage: document.getElementById('lockStage'),
    video: document.getElementById('lockVideo'),
    canvas: document.getElementById('lockCanvas'),
    shot: document.getElementById('lockShot'),
    hint: document.getElementById('lockHint'),
    shoot: document.getElementById('lockShoot'),
    closeBtn: document.getElementById('lockClose')
  };

  // وضع العرض: لينك البورتفوليو بيجي بـ ?demo=1، والقفل بيتعطل في اللينك ده بس.
  // التطبيق اللي على الشاشة الرئيسية بيفتح من غير ?demo، فالقفل بيفضل زي ما هو.
  const DEMO_MODE = (function () {
    try {
      return new URLSearchParams(window.location.search).get('demo') === '1';
    } catch (e) {
      return false;
    }
  })();

  if (DEMO_MODE) {
    // نسيب سطر صغير يوضح إن القفل موجود بس متعطل في وضع العرض
    const demoNote = document.getElementById('demoNote');
    if (demoNote) demoNote.hidden = false;
    // من غير قفل خالص: الدوال اللي app.js بينده عليها تبقى فاضية
    window.PrayerLock = {
      onPrayerReached: function () {},
      afterLoad: function () {},
      preview: function () {},
      open: function () {},
      close: function () {}
    };
    return;
  }

  const SEEN_KEY = 'prayer-lock-seen'; // الصلوات اللي الشاشة ظهرت لها النهاردة
  const SHOT_HOLD_MS = 1800;           // قد إيه الصورة تفضل ظاهرة قبل ما الشاشة تتفتح
  const RETRY_MS = 4000;               // لو الكاميرا مشتغلتش، نحاول تاني كل 4 ثواني

  let stream = null;      // الفيديو اللي جاي من الكاميرا
  let isPreview = false;  // الشاشة مفتوحة كتجربة (مش ميعاد صلاة حقيقي)
  let lastPrayer = null;  // آخر صلاة عرضناها
  let slowTimer = null;   // مؤقت: لو الكاميرا اتأخرت، منسيبش الشاشة معلقة
  let retryTimer = null;  // مؤقت: محاولة تانية للكاميرا
  let previewFixed = false; // لو في اللينك صلاة محددة، منغيّرهاش بالصلاة القادمة

  // ---------- 2) تذكّر إن الشاشة ظهرت لصلاة معينة ----------
  // عشان لو الصفحة اتعملها refresh في نفس الدقيقة، الشاشة متظهرش تاني.

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function readSeen() {
    try {
      const data = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null');
      if (!data || data.date !== todayKey()) return { date: todayKey(), keys: [] };
      return data;
    } catch (e) {
      return { date: todayKey(), keys: [] };
    }
  }

  function wasShown(prayer) {
    if (!prayer || !prayer.key) return false;
    return readSeen().keys.indexOf(prayer.key) !== -1;
  }

  function markShown(prayer) {
    if (!prayer || !prayer.key) return;
    try {
      const data = readSeen();
      if (data.keys.indexOf(prayer.key) === -1) data.keys.push(prayer.key);
      localStorage.setItem(SEEN_KEY, JSON.stringify(data));
    } catch (e) {
      // التخزين ممنوع؟ مش مشكلة، أسوأ حاجة إن الشاشة تظهر تاني بعد refresh
    }
  }

  // ---------- 3) حالات الكاميرا ----------
  // بنحط الحالة في data-cam على الشاشة، والـ CSS هو اللي بيوري ويخفي

  // الجملة اللي تحت إطار الكاميرا، بتتغير حسب الحالة
  const HINT_TEXT = {
    loading: 'صوّري المصلية عشان الشاشة تتفتح',
    live: 'صوّري المصلية عشان الشاشة تتفتح',
    done: 'تم، الشاشة هتفتح دلوقتي…',
    error: '' // مش بنقولها حاجة لو الكاميرا مش متاحة، بنحاول لوحدنا
  };

  function setCam(state) {
    screenEl.dataset.cam = state;
    el.hint.textContent = HINT_TEXT[state] || '';

    // أي حالة غير "بنفتح الكاميرا" معناها إن المؤقت مش محتاجينه
    if (state !== 'loading' && slowTimer) {
      clearTimeout(slowTimer);
      slowTimer = null;
    }
  }

  function clearRetry() {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  // ---------- 4) الكاميرا ----------

  function stopStream() {
    if (stream) {
      stream.getTracks().forEach(function (track) { track.stop(); });
      stream = null;
    }
    el.video.srcObject = null;
  }

  async function startCamera() {
    if (screenEl.hidden) return; // الشاشة اتقفلت خلاص

    clearRetry();
    setCam('loading');

    // لو الكاميرا مردتش خلال 8 ثواني، بنعتبرها فشلت ونحاول تاني لوحدنا
    slowTimer = setTimeout(function () {
      if (screenEl.dataset.cam === 'loading') cameraFailed();
    }, 8000);

    // في متصفح قديم أو صفحة مش HTTPS ممكن getUserMedia مش موجودة أصلاً
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFailed();
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } }, // الكاميرا الخلفية لو موجودة
        audio: false
      });
      el.video.srcObject = stream;
      await el.video.play();
      setCam('live');
    } catch (err) {
      cameraFailed();
    }
  }

  // الكاميرا مشتغلتش (مرفوضة أو مش موجودة أو مشغولة):
  // مفيش رسالة ومفيش زرار تخطي — بنحاول نفتحها تاني كل شوية لوحدنا.
  function cameraFailed() {
    stopStream();
    setCam('error');
    clearRetry();
    if (screenEl.hidden) return;
    retryTimer = setTimeout(startCamera, RETRY_MS);
  }

  // ---------- 5) التصوير ----------

  function shoot() {
    if (!el.video.videoWidth) return; // لسه مفيش صورة من الكاميرا

    const canvas = el.canvas;
    canvas.width = el.video.videoWidth;
    canvas.height = el.video.videoHeight;
    canvas.getContext('2d').drawImage(el.video, 0, 0, canvas.width, canvas.height);

    // بنحوّل اللي اتفرش على الـ canvas لصورة jpeg ونعرضها
    el.shot.src = canvas.toDataURL('image/jpeg', 0.85);

    clearRetry();
    stopStream();
    setCam('done');

    // نعرض الصورة شوية وبعدين الشاشة تتفتح
    setTimeout(unlock, SHOT_HOLD_MS);
  }

  // دي الطريقة الوحيدة اللي بيها الشاشة بتتفتح في القفل الحقيقي
  function unlock() {
    // في وضع التجربة مش بنسجل إن الشاشة ظهرت، عشان القفل الحقيقي ميتلغيش
    if (!isPreview) markShown(lastPrayer);
    close();
  }

  // ---------- 6) الفتح والقفل ----------

  function open(prayer, options) {
    const opts = options || {};
    isPreview = Boolean(opts.preview);
    if (prayer) lastPrayer = prayer;

    const shown = lastPrayer || { label: 'الصلاة', timeText: '' };
    el.eyebrow.textContent = isPreview ? 'تجربة شاشة القفل' : 'حان وقت الصلاة';
    el.title.textContent = shown.label || 'الصلاة';
    el.time.textContent = shown.timeText || '';
    el.closeBtn.hidden = !isPreview; // زرار الإغلاق في وضع التجربة بس

    screenEl.hidden = false;
    document.body.classList.add('lock-open');
    startCamera();
  }

  function close() {
    clearRetry();
    stopStream();
    screenEl.hidden = true;
    document.body.classList.remove('lock-open');
  }

  // ---------- 7) اللي بيحصل لما الصلاة تدخل ----------

  // app.js بينده الدالة دي لما العدّاد يوصل صفر
  function onPrayerReached(prayer) {
    if (!prayer || wasShown(prayer)) return;
    markShown(prayer); // نسجلها فوراً عشان متتكررش
    open(prayer, { preview: false });
  }

  // app.js بينده الدالة دي بعد كل تحميل للمواقيت
  function afterLoad(info) {
    if (!info) return;

    // الشاشة مفتوحة في وضع التجربة؟ نحدّث النصوص بالصلاة القادمة الحقيقية
    if (isPreview && !previewFixed && !screenEl.hidden && info.next) {
      lastPrayer = info.next;
      el.title.textContent = info.next.label;
      el.time.textContent = info.next.timeText;
    }

    // الصفحة اتفتحت في نفس الدقيقة اللي الصلاة دخلت فيها؟ نفتح الشاشة
    const prev = info.prev;
    if (!prev || !prev.key || prev.key === 'midnight') return;
    if (wasShown(prev)) return;
    const since = Date.now() - (prev.at || 0);
    if (since >= 0 && since < 60000) onPrayerReached(prev);
  }

  // ---------- 8) وضع التجربة ----------
  // مش ظاهر لأي حد في الصفحة: بيشتغل بس لو اللينك فيه ?lock=1
  // (عشان تقدري تصوّري فيديو للشاشة من غير ما تستني ميعاد صلاة)

  function preview(prayer) {
    open(prayer || lastPrayer || { label: 'المغرب', timeText: '٦:١٢ م' }, { preview: true });
  }

  function previewFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const flag = params.get('lock');
      if (!flag || flag === '0') return;

      const wanted = params.get('prayer'); // ممكن نحدد صلاة معينة: ?lock=1&prayer=العشاء
      previewFixed = Boolean(wanted);
      preview(wanted ? { label: wanted, timeText: '' } : null);
    } catch (e) {
      // متصفح قديم من غير URLSearchParams؟ نكمل عادي
    }
  }

  // ---------- 9) الأزرار ----------

  el.shoot.addEventListener('click', shoot);

  // لو الكاميرا وقعت، دوسة على الإطار بتحاول تفتحها على طول
  if (el.stage) {
    el.stage.addEventListener('click', function () {
      if (screenEl.dataset.cam === 'error') startCamera();
    });
  }

  el.closeBtn.addEventListener('click', function () { if (isPreview) close(); });

  // Esc يقفل وضع التجربة بس — القفل الحقيقي مش بيتقفل بالكيبورد
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !screenEl.hidden && isPreview) close();
  });

  // ---------- 10) البداية ----------

  // بنعرض الأدوات لباقي الملفات (app.js بينده onPrayerReached و afterLoad)
  window.PrayerLock = {
    onPrayerReached: onPrayerReached,
    afterLoad: afterLoad,
    preview: preview,
    open: open,
    close: close
  };

  previewFromUrl();
})();
