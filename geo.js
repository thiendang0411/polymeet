// Đoán ngôn ngữ theo quốc gia của địa chỉ IP. Dữ liệu IP → quốc gia nằm trong gói ip3country (không gửi IP đi đâu).
const ip3 = require('ip3country');
ip3.init();
// Nước dùng nhiều ngôn ngữ: ngôn ngữ chính đứng đầu, nếu trình duyệt đang dùng một trong số đó thì theo trình duyệt
const MAP = {
  vi: 'VN', ja: 'JP', ko: 'KR KP', th: 'TH', id: 'ID', km: 'KH', lo: 'LA',
  zh: 'CN TW MO', 'zh,en': 'HK', 'ms,en,zh': 'MY', ms: 'BN', 'en,zh,ms': 'SG', 'en,hi': 'IN',
  en: 'US GB IE AU NZ PH ZA NG GH KE UG ZW ZM JM TT BS BB MT', 'en,fr': 'CA',
  fr: 'FR MC SN CI ML BF NE TG BJ CG CD GA GN MG HT', 'fr,de': 'LU BE', 'fr,ar': 'DJ', 'fr,en': 'CM',
  de: 'DE AT LI', 'de,fr,it': 'CH', it: 'IT SM VA',
  es: 'ES MX AR CO CL PE VE EC GT CU BO DO HN PY SV NI CR PA UY PR GQ', pt: 'PT BR AO MZ CV GW ST TL',
  ru: 'RU BY KZ KG', ar: 'SA AE EG IQ JO KW LB LY OM QA SY YE BH SD PS', 'ar,fr': 'MA TN DZ MR',
};
const BY_COUNTRY = {};
for (const [langs, list] of Object.entries(MAP)) for (const c of list.split(' ')) BY_COUNTRY[c] = langs.split(',');

/** Danh sách ngôn ngữ trình duyệt ưa dùng, đã lọc theo các ngôn ngữ hệ thống có */
function accepted(header, supported) {
  return String(header || '').split(',').map((x) => { const [l, q] = x.trim().split(';q='); return [l.slice(0, 2).toLowerCase(), q ? Number(q) || 0 : 1]; })
    .filter(([l]) => supported[l]).sort((a, b) => b[1] - a[1]).map(([l]) => l);
}
function countryOf(headers, ip) {
  const cf = String(headers['cf-ipcountry'] || '').toUpperCase();
  if (/^[A-Z]{2}$/.test(cf) && cf !== 'XX') return cf;
  const v4 = String(ip || '').replace(/^::ffff:/i, '');
  try { return /^\d+\.\d+\.\d+\.\d+$/.test(v4) ? ip3.lookupStr(v4) || null : null; } catch { return null; }
}
/** { country, lang }: lang = null khi không đoán được gì */
function guess(headers, ip, supported) {
  const country = countryOf(headers, ip), acc = accepted(headers['accept-language'], supported);
  const own = BY_COUNTRY[country];
  return { country, lang: own ? acc.find((l) => own.includes(l)) || own[0] : acc[0] || null };
}
module.exports = { guess };
