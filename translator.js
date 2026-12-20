// Dịch thuật nhiều nhà cung cấp, tự chuyển sang nhà cung cấp kế tiếp khi lỗi.
//  - "fast"    : dùng cho câu đang nói dở (ưu tiên tốc độ)  -> Google > DeepL > Claude > MyMemory
//  - "quality" : dùng cho câu hoàn chỉnh & chat (ưu tiên chất lượng, có streaming) -> Claude > DeepL > Google > MyMemory
const LANG_NAMES = {
  vi: 'Vietnamese', en: 'English', zh: 'Chinese (Simplified)', ja: 'Japanese', ko: 'Korean',
  fr: 'French', de: 'German', es: 'Spanish', th: 'Thai', id: 'Indonesian', ru: 'Russian',
  pt: 'Portuguese', it: 'Italian', ar: 'Arabic', hi: 'Hindi', ms: 'Malay', km: 'Khmer', lo: 'Lao',
};

// Khóa có thể đổi lúc đang chạy (trang /admin) -> các object dưới đây được cập nhật tại chỗ
const KEYS = {};
const FAST = [];
const QUALITY = [];
const providers = {};
const CLAUDE_MODEL = process.env.TRANSLATE_MODEL || 'claude-haiku-5-5';
const MYMEMORY_EMAIL = process.env.MYMEMORY_EMAIL || '';
function reloadKeys() {
  Object.assign(KEYS, {
    google: process.env.GOOGLE_TRANSLATE_API_KEY || '',
    deepl: process.env.DEEPL_API_KEY || '',
    claude: process.env.ANTHROPIC_API_KEY || '',
    // Google Translate công khai (không cần khóa, không chính thức: dùng tạm khi chưa có khóa trả phí)
    gfree: process.env.TRANSLATE_FREE_GOOGLE === '0' ? '' : 'free',
    mymemory: 'free',
  });
  const parseOrder = (s, d) => (s ? s.split(',').map((x) => x.trim()) : d).filter((p) => KEYS[p]);
  FAST.splice(0, FAST.length, ...parseOrder(process.env.TRANSLATE_FAST_ORDER, ['google', 'deepl', 'gfree', 'claude', 'mymemory']));
  QUALITY.splice(0, QUALITY.length, ...parseOrder(process.env.TRANSLATE_QUALITY_ORDER, ['claude', 'deepl', 'google', 'gfree', 'mymemory']));
  providers.fast = FAST[0];
  providers.quality = QUALITY[0];
  providers.available = Object.keys(KEYS).filter((k) => KEYS[k]);
  providers.paid = providers.available.some((p) => ['google', 'deepl', 'claude'].includes(p));
  if (typeof cache !== 'undefined') cache.clear();
}
// ---------- LRU cache ----------
const cache = new Map();
const CACHE_MAX = 20000;
reloadKeys();
function cacheGet(k) {
  const v = cache.get(k);
  if (v !== undefined) { cache.delete(k); cache.set(k, v); }
  return v;
}
function cacheSet(k, v) { cache.set(k, v); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); }

// ---------- Google Cloud Translation (nhanh nhất, ~100-200ms) ----------
const gCode = (l) => (l === 'zh' ? 'zh-CN' : l);
async function viaGoogle(text, from, to) {
  const res = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${KEYS.google}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ q: text, source: gCode(from), target: gCode(to), format: 'text' }),
  });
  if (!res.ok) throw new Error(`Google ${res.status}: ${(await res.text()).slice(0, 150)}`);
  const data = await res.json();
  return data.data.translations[0].translatedText;
}

// ---------- DeepL ----------
const deeplBad = new Set();
const dTarget = (l) => ({ en: 'EN-US', pt: 'PT-BR', zh: 'ZH-HANS' }[l] || l.toUpperCase());
async function viaDeepl(text, from, to) {
  const pair = `${from}|${to}`;
  if (deeplBad.has(pair)) throw new Error('DeepL: unsupported pair');
  const host = KEYS.deepl.endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
  const res = await fetch(`https://${host}/v2/translate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `DeepL-Auth-Key ${KEYS.deepl}` },
    body: JSON.stringify({ text: [text], source_lang: from.toUpperCase(), target_lang: dTarget(to) }),
  });
  if (res.status === 400) { deeplBad.add(pair); throw new Error('DeepL: unsupported pair'); }
  if (!res.ok) throw new Error(`DeepL ${res.status}`);
  const data = await res.json();
  return data.translations[0].text;
}

// ---------- Claude (chất lượng cao, hiểu ngữ cảnh, streaming) ----------
function claudeSystem(from, to, context) {
  return (
    `You are a professional simultaneous interpreter in a live international business meeting. ` +
    `Translate the user's text from ${LANG_NAMES[from] || from} into ${LANG_NAMES[to] || to}. ` +
    `The text is live speech-to-text or chat: silently fix obvious recognition errors, keep names, numbers, ` +
    `product names and technical terms accurate, and use natural, fluent, polite business language. ` +
    `Output ONLY the translation: no quotes, notes, or explanations. If already in the target language, output it unchanged.` +
    (context ? `\n\nMeeting context and glossary (follow it strictly):\n${context}` : '')
  );
}
async function viaClaude(text, from, to, { context, onPartial } = {}) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': KEYS.claude, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      stream: !!onPartial,
      system: claudeSystem(from, to, context),
      messages: [{ role: 'user', content: text }],
    }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 150)}`);
  if (!onPartial) {
    const data = await res.json();
    return data.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  }
  // Đọc luồng SSE, đẩy bản dịch từng phần cho người nghe
  let acc = '', buf = '', last = 0;
  const dec = new TextDecoder();
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      try {
        const ev = JSON.parse(line.slice(5));
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
          acc += ev.delta.text;
          if (Date.now() - last > 90) { last = Date.now(); onPartial(acc.trim()); }
        }
      } catch { /* ignore keepalive */ }
    }
  }
  return acc.trim();
}

// ---------- Google Translate công khai (miễn phí) ----------
async function viaGoogleFree(text, from, to) {
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  for (const [k, v] of Object.entries({ client: 'gtx', sl: gCode(from), tl: gCode(to), dt: 't', q: text.slice(0, 4500) })) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`GoogleFree ${res.status}`);
  const data = await res.json();
  return (data[0] || []).map((x) => x[0] || '').join('').trim();
}

// ---------- MyMemory (miễn phí, chậm, có giới hạn theo ngày) ----------
let mymemoryOffUntil = 0;
async function viaMyMemory(text, from, to) {
  if (Date.now() < mymemoryOffUntil) throw new Error('MyMemory: quota exhausted');
  const url = new URL('https://api.mymemory.translated.net/get');
  url.searchParams.set('q', text.slice(0, 480));
  url.searchParams.set('langpair', `${gCode(from)}|${gCode(to)}`);
  if (MYMEMORY_EMAIL) url.searchParams.set('de', MYMEMORY_EMAIL);
  const res = await fetch(url);
  if (res.status === 429) mymemoryOffUntil = Date.now() + 3600e3; // hết hạn mức: nghỉ 1 giờ, không gọi dồn
  if (!res.ok) throw new Error(`MyMemory ${res.status}`);
  const data = await res.json();
  if (String(data.responseStatus) !== '200') throw new Error(`MyMemory: ${data.responseDetails}`);
  return String(data.responseData?.translatedText || '').trim();
}

const FN = { google: viaGoogle, deepl: viaDeepl, claude: viaClaude, gfree: viaGoogleFree, mymemory: viaMyMemory };

/**
 * @param {'fast'|'quality'} opts.mode
 * @param {string} opts.context  bối cảnh / thuật ngữ cuộc họp (chỉ Claude dùng)
 * @param {(partial:string)=>void} opts.onPartial  nhận bản dịch từng phần (streaming)
 */
async function translate(text, from, to, { mode = 'quality', context = '', onPartial } = {}) {
  text = String(text || '').trim();
  if (!text || from === to) return text;
  const key = `${from}|${to}|${context.length}|${text}`;
  const hit = cacheGet(key);
  if (hit && (mode === 'fast' || hit.q)) return hit.t;
  let lastErr;
  for (const p of mode === 'fast' ? FAST : QUALITY) {
    try {
      const t = await FN[p](text, from, to, { context, onPartial: mode === 'quality' ? onPartial : undefined });
      if (!t) throw new Error(`${p}: empty`);
      cacheSet(key, { t, q: mode === 'quality' || p === QUALITY[0] });
      return t;
    } catch (e) { lastErr = e; console.warn('[translate]', e.message); }
  }
  throw lastErr || new Error('No translation provider');
}

// Dịch cả bộ chuỗi giao diện (JSON) — Claude dịch một lần, các nhà cung cấp khác dịch từng chuỗi
async function translateDict(dict, to) {
  const all = Object.entries(dict);
  const placeholders = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  const out = {};
  let entries = Object.entries(dict);
  if (KEYS.claude) {
    // chia nhỏ (~70 chuỗi mỗi lần) để câu trả lời không bị cắt ngang với ngôn ngữ dài như Khmer/Thái
    const groups = [];
    for (let i = 0; i < all.length; i += 70) groups.push(all.slice(i, i + 70));
    const failed = [];
    await Promise.all(groups.map(async (g) => {
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": KEYS.claude, "anthropic-version": "2023-06-01" },
          body: JSON.stringify({
            model: CLAUDE_MODEL, max_tokens: 8000,
            system: `Translate the JSON values (English UI strings of a video meeting & team chat app) into ${LANG_NAMES[to] || to}. Keep keys unchanged, keep {placeholders} and the brand name PolyMeet exactly, keep it short like a real app UI. Output ONLY the JSON object.`,
            messages: [{ role: "user", content: JSON.stringify(Object.fromEntries(g)) }],
          }),
        });
        const data = await res.json();
        const txt = data.content.map((x) => x.text || "").join("");
        const parsed = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
        for (const [k, v] of g) { if (typeof parsed[k] === "string" && placeholders(parsed[k]) === placeholders(v)) out[k] = parsed[k]; else failed.push([k, v]); }
      } catch (e) { console.warn("[i18n] Claude batch failed:", e.message); failed.push(...g); }
    }));
    if (!failed.length) return out;
    entries = failed;
  }
  // Không có Claude: gộp ~40 chuỗi mỗi lần gọi (mỗi chuỗi một dòng), chạy song song
  const todo = [];
  if (KEYS.gfree) {
    const chunks = [];
    for (let i = 0; i < entries.length; i += 40) chunks.push(entries.slice(i, i + 40));
    await Promise.all(chunks.map(async (chunk) => {
      try {
        const lines = (await viaGoogleFree(chunk.map(([, v]) => v.replace(/\n/g, ' ')).join('\n'), 'en', to)).split('\n');
        if (lines.length !== chunk.length) throw new Error('line mismatch');
        chunk.forEach(([k, v], j) => { const t = lines[j].trim(); if (t && placeholders(t) === placeholders(v)) out[k] = t; else todo.push([k, v]); });
      } catch { todo.push(...chunk); }
    }));
  } else todo.push(...entries);
  let idx = 0;
  const worker = async () => {
    while (idx < todo.length) {
      const [k, v] = todo[idx++];
      try {
        const t = await translate(v, 'en', to, { mode: 'fast' });
        out[k] = placeholders(t) === placeholders(v) ? t : v;
      } catch { out[k] = v; }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return out;
}

/** Dịch một danh sách câu ngắn (phương án bình chọn, câu hỏi trắc nghiệm). Câu nào lỗi thì giữ nguyên bản gốc; lỗi hết thì báo lỗi. */
async function translateList(list, from, to, { context = '' } = {}) {
  if (from === to) return [...list];
  const out = list.map((x) => cacheGet(`${from}|${to}|${context.length}|${x}`)?.t);
  let todo = list.map((_, i) => i).filter((i) => out[i] === undefined);
  // bản miễn phí giới hạn số lần gọi: gộp nhiều câu vào một lần, mỗi câu một dòng
  if (QUALITY[0] === 'gfree' || (!providers.paid && KEYS.gfree)) {
    const chunks = []; let size = 1e9;
    for (const i of todo) { const n = list[i].length + 1; if (size + n > 1400 || chunks.at(-1).length >= 40) { chunks.push([]); size = 0; } chunks.at(-1).push(i); size += n; }
    await Promise.all(chunks.map(async (c) => {
      try {
        const lines = (await viaGoogleFree(c.map((i) => list[i].replace(/\s*\n\s*/g, ' ')).join('\n'), from, to)).split('\n');
        if (lines.length === c.length && lines.every((l) => l.trim())) c.forEach((i, j) => { out[i] = lines[j].trim(); });
      } catch { /* dịch lại từng câu ở dưới */ }
    }));
    todo = todo.filter((i) => out[i] === undefined);
  }
  let k = 0, fail = 0, last; const n = todo.length;
  await Promise.all(Array.from({ length: Math.min(5, n) }, async () => {
    while (k < n) { const i = todo[k++]; try { out[i] = await translate(list[i], from, to, { mode: 'quality', context }); } catch (e) { out[i] = list[i]; fail++; last = e; } }
  }));
  if (n && fail === n && n === list.length) throw last;
  return out;
}

// ---------- Nhận ra tiếng thật của câu chữ ----------
// Người dùng có thể chọn tiếng Việt nhưng gõ tiếng Anh (hoặc ngược lại). Nếu cứ tin ngôn ngữ đã chọn,
// người cùng ngôn ngữ đó sẽ không được dịch. Hàm này đoán tiếng thật; chỉ hỏi Google khi chữ Latin còn mơ hồ.
const VI_RE = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const SCRIPTS = [[/[\u3040-\u30ff]/, 'ja'], [/[\uac00-\ud7af]/, 'ko'], [/[\u0e00-\u0e7f]/, 'th'], [/[\u0e80-\u0eff]/, 'lo'],
  [/[\u1780-\u17ff]/, 'km'], [/[\u0600-\u06ff]/, 'ar'], [/[\u0900-\u097f]/, 'hi'], [/[\u0400-\u04ff]/, 'ru'], [/[\u4e00-\u9fff]/, 'zh']];
const NON_LATIN = new Set(['zh', 'ja', 'ko', 'th', 'lo', 'km', 'ar', 'hi', 'ru']);
const detCache = new Map();
async function detectLang(text, declared) {
  const s = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/@\S+/g, ' ').trim();
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (letters < 2) return declared;
  for (const [re, l] of SCRIPTS) {
    const n = (s.match(new RegExp(re.source, 'g')) || []).length;
    if (n >= Math.max(2, letters * 0.3)) return l === 'zh' && declared === 'ja' ? 'ja' : l;
  }
  if (VI_RE.test(s)) return 'vi';
  const words = s.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
  // chữ Latin không dấu tiếng Việt: chỉ nghi ngờ khi người gửi chọn tiếng Việt hoặc một ngôn ngữ không dùng chữ Latin
  if (!(declared === 'vi' || NON_LATIN.has(declared)) || words < 2) return declared;
  const key = `${declared}|${s.slice(0, 300)}`;
  if (detCache.has(key)) return detCache.get(key);
  let out = declared;
  try {
    const url = new URL('https://translate.googleapis.com/translate_a/single');
    for (const [k, v] of Object.entries({ client: 'gtx', sl: 'auto', tl: declared === 'en' ? 'vi' : 'en', dt: 't', q: s.slice(0, 300) })) url.searchParams.set(k, v);
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (res.ok) {
      const data = await res.json();
      const g = String(data[2] || '').toLowerCase().split('-')[0];
      if (LANG_NAMES[g]) out = g;
    }
  } catch { /* không đoán được thì giữ ngôn ngữ người gửi đã chọn */ }
  detCache.set(key, out); if (detCache.size > 2000) detCache.delete(detCache.keys().next().value);
  return out;
}

module.exports = { translate, translateDict, translateList, detectLang, providers, reloadKeys, LANG_NAMES };
