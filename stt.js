// Nghe giọng nói thành chữ ở máy chủ (thay cho bộ nghe của trình duyệt):
// chính xác hơn, chạy được trên điện thoại, không giành micro với cuộc gọi.
//  - ElevenLabs Scribe (dùng chung khóa với giọng đọc)
//  - OpenAI gpt-4o-transcribe (nếu không có ElevenLabs)
// Trình duyệt cắt tiếng thành từng câu (theo lúc ngừng nói) rồi gửi lên; ở đây chỉ chuyển cho dịch vụ và trả chữ về.

const provider = () => (process.env.ELEVENLABS_API_KEY ? 'elevenlabs' : process.env.OPENAI_API_KEY ? 'openai' : null);

// Câu "ma" mà các bộ nghe hay tự bịa ra khi đoạn tiếng gần như im lặng
const GHOSTS = [
  /^(\.|…|\s)*$/, /subscribe/i, /đăng ký kênh/i, /ghiền mì gõ/i, /cảm ơn các bạn đã (xem|theo dõi)/i,
  /thanks for watching/i, /字幕/, /ご視聴ありがとうございました/, /^\(.*\)$/, /^\[.*\]$/,
];
const ghost = (t) => GHOSTS.some((re) => re.test(t));

function fileName(mime) { return /mp4|m4a|aac/.test(mime) ? 'seg.m4a' : /ogg/.test(mime) ? 'seg.ogg' : 'seg.webm'; }

/**
 * @param {Buffer} buf đoạn tiếng (webm/ogg/mp4)
 * @param {{ mime: string, lang: string, prompt?: string }} o
 * @returns {Promise<string>} chữ nghe được ('' nếu không có gì)
 */
async function transcribe(buf, { mime, lang, prompt }) {
  const p = provider();
  if (!p) throw new Error('nostt');
  const type = String(mime || 'audio/webm').split(';')[0];
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type }), fileName(type));
  let url, headers;
  if (p === 'elevenlabs') {
    url = 'https://api.elevenlabs.io/v1/speech-to-text';
    headers = { 'xi-api-key': process.env.ELEVENLABS_API_KEY };
    fd.append('model_id', process.env.ELEVENLABS_STT_MODEL || 'scribe_v2');
    if (lang) fd.append('language_code', lang);
    fd.append('tag_audio_events', 'false');
    fd.append('diarize', 'false');
  } else {
    url = 'https://api.openai.com/v1/audio/transcriptions';
    headers = { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` };
    fd.append('model', process.env.OPENAI_STT_MODEL || 'gpt-4o-transcribe');
    if (lang) fd.append('language', lang);
    if (prompt) fd.append('prompt', prompt.slice(-400));
    fd.append('response_format', 'json');
  }
  const r = await fetch(url, { method: 'POST', headers, body: fd, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${p} ${r.status} ${JSON.stringify(j.detail || j.error || j).slice(0, 160)}`);
  // tiếng ồn hay làm bộ nghe lặp một từ nhiều lần: giữ lại tối đa 2 lần
  const text = String(j.text || '').replace(/\s+/g, ' ').trim().replace(/(?<![\p{L}\p{N}])([\p{L}\p{N}']+)(?:[,.\s]+\1(?![\p{L}\p{N}])){2,}/giu, '$1, $1');
  return ghost(text) ? '' : text;
}

module.exports = { provider, transcribe };
