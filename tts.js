// Giọng đọc AI tự nhiên (neural TTS), phát dạng stream để bắt đầu nói ngay khi có âm thanh đầu tiên.
//  - ElevenLabs (eleven_flash_v2_5: độ trễ rất thấp, đa ngôn ngữ, giọng rất tự nhiên)
//  - OpenAI (gpt-4o-mini-tts: tự nhiên, điều chỉnh được phong cách đọc)
// Không có key -> client dùng giọng "Natural/Online" tốt nhất của trình duyệt.
let EL_KEY, OA_KEY, provider;
function reload() {
  EL_KEY = process.env.ELEVENLABS_API_KEY || '';
  OA_KEY = process.env.OPENAI_API_KEY || '';
  provider = EL_KEY ? 'elevenlabs' : OA_KEY ? 'openai' : null;
  if (typeof cache !== 'undefined') cache.clear();
}

const list = (s, d) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : d);
const VOICES = {
  elevenlabs: {
    f: list(process.env.ELEVENLABS_VOICES_FEMALE, ['EXAVITQu4vr4xnSDxMaL', '21m00Tcm4TlvDq8ikWAM', 'XrExE9yKIg1WjnnlVkGX']),
    m: list(process.env.ELEVENLABS_VOICES_MALE, ['pNInz6obpgDQGcFmaJgB', 'TX3LPaxmHKxFdv7VOQHJ', 'onwK4e9ZLuTAKqWW03F9']),
  },
  openai: {
    f: list(process.env.OPENAI_VOICES_FEMALE, ['coral', 'shimmer', 'nova']),
    m: list(process.env.OPENAI_VOICES_MALE, ['ash', 'echo', 'onyx']),
  },
};
const EL_MODEL = process.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5';
const OA_MODEL = process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts';
const STYLE =
  'Speak like a professional simultaneous interpreter: natural, smooth and fluent, connected phrasing, ' +
  'calm neutral tone, steady moderate pace, no dramatic emphasis.';

function pickVoice(gender, slot) {
  const v = VOICES[provider][gender === 'm' ? 'm' : 'f'];
  return v[Math.abs(slot | 0) % v.length];
}

/** Trả về Response (fetch) có body là luồng mp3 */
async function synth(text, lang, gender, slot) {
  const voice = pickVoice(gender, slot);
  if (provider === 'elevenlabs') {
    const call = (withLang) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/stream?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'xi-api-key': EL_KEY, accept: 'audio/mpeg' },
      body: JSON.stringify({
        text, model_id: EL_MODEL,
        ...(withLang ? { language_code: lang } : {}),
        voice_settings: { stability: 0.55, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
      }),
    });
    let res = await call(true);
    if (res.status === 400 || res.status === 422) res = await call(false); // ngôn ngữ không hỗ trợ language_code
    return res;
  }
  if (provider === 'openai') {
    return fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${OA_KEY}` },
      body: JSON.stringify({ model: OA_MODEL, voice, input: text, instructions: STYLE, response_format: 'mp3' }),
    });
  }
  throw new Error('No TTS provider');
}

// Bộ nhớ đệm + gộp yêu cầu trùng (nhiều người cùng ngôn ngữ chỉ tốn 1 lần tổng hợp)
const cache = new Map();
const inflight = new Map();
const CACHE_MAX = 400;
reload();

async function handle(req, res, { text, lang, gender, slot }) {
  const key = `${provider}|${lang}|${gender}|${slot}|${text}`;
  const send = (buf) => { res.setHeader('content-type', 'audio/mpeg'); res.setHeader('cache-control', 'private, max-age=600'); res.end(buf); };
  if (cache.has(key)) return send(cache.get(key));
  if (inflight.has(key)) { try { return send(await inflight.get(key)); } catch { return res.status(502).end(); } }

  let resolve, reject;
  const p = new Promise((a, b) => { resolve = a; reject = b; });
  p.catch(() => {});
  inflight.set(key, p);
  try {
    const r = await synth(text, lang, gender, slot);
    if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 150)}`);
    res.setHeader('content-type', 'audio/mpeg');
    res.setHeader('cache-control', 'private, max-age=600');
    const chunks = [];
    for await (const c of r.body) { const b = Buffer.from(c); chunks.push(b); res.write(b); }
    res.end();
    const buf = Buffer.concat(chunks);
    cache.set(key, buf); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    resolve(buf);
  } catch (e) {
    console.warn('[tts]', e.message);
    reject(e);
    if (!res.headersSent) res.status(502).json({ error: 'tts_failed' }); else res.end();
  } finally {
    inflight.delete(key);
  }
}

module.exports = { get provider() { return provider; }, handle, reload, synth };
