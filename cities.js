/* ============================================================
   cities.js — بيانات المدن
   ------------------------------------------------------------
   كل مدينة ليها: الاسم اللي بيظهر للمستخدم، الإحداثيات
   (خط العرض lat وخط الطول lng) اللي بنبعتهم للـ API،
   ورقم طريقة الحساب method (5 = الهيئة المصرية العامة للمسح).
   كل المدن هنا بتوقيت مصر، فمفيش فروق توقيت بينهم.
   ============================================================ */

const CITIES = [
  { id: 'mansoura',  name: 'المنصورة',     lat: 31.0409, lng: 31.3785, method: 5 },
  { id: 'cairo',     name: 'القاهرة',      lat: 30.0444, lng: 31.2357, method: 5 },
  { id: 'alexandria',name: 'الإسكندرية',   lat: 31.2001, lng: 29.9187, method: 5 },
  { id: 'tanta',     name: 'طنطا',         lat: 30.7865, lng: 31.0004, method: 5 },
  { id: 'giza',      name: 'الجيزة',       lat: 30.0131, lng: 31.2089, method: 5 },
  { id: 'damietta',  name: 'دمياط',        lat: 31.4165, lng: 31.8133, method: 5 },
  { id: 'zagazig',   name: 'الزقازيق',     lat: 30.5877, lng: 31.5020, method: 5 },
  { id: 'portsaid',  name: 'بورسعيد',      lat: 31.2653, lng: 32.3019, method: 5 },
  { id: 'ismailia',  name: 'الإسماعيلية',  lat: 30.5965, lng: 32.2715, method: 5 },
  { id: 'suez',      name: 'السويس',       lat: 29.9668, lng: 32.5498, method: 5 },
  { id: 'damanhour', name: 'دمنهور',       lat: 31.0341, lng: 30.4682, method: 5 },
  { id: 'kafrelsheikh', name: 'كفر الشيخ', lat: 31.1107, lng: 30.9388, method: 5 },
  { id: 'minya',     name: 'المنيا',       lat: 28.1099, lng: 30.7503, method: 5 },
  { id: 'asyut',     name: 'أسيوط',        lat: 27.1809, lng: 31.1837, method: 5 },
  { id: 'luxor',     name: 'الأقصر',       lat: 25.6872, lng: 32.6396, method: 5 },
  { id: 'aswan',     name: 'أسوان',        lat: 24.0889, lng: 32.8998, method: 5 },
  { id: 'hurghada',  name: 'الغردقة',      lat: 27.2579, lng: 33.8116, method: 5 },
  { id: 'sharm',     name: 'شرم الشيخ',    lat: 27.9158, lng: 34.3300, method: 5 }
];

/* المدينة الافتراضية لو المستخدم لسه مختارش حاجة */
const DEFAULT_CITY_ID = 'mansoura';
