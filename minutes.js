// Biên bản cuộc họp: AI tóm tắt + phân công việc, xuất file Word chuẩn văn bản, gửi email.
const Anthropic = require('@anthropic-ai/sdk');
const nodemailer = require('nodemailer');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType,
  BorderStyle, Footer, PageNumber, VerticalAlign, HeightRule,
} = require('docx');
const { translateDict, LANG_NAMES } = require('./translator');

const MODEL = () => process.env.MINUTES_MODEL || 'claude-opus-5-5';
let client = null, clientKey = '';
const ai = () => {
  const k = process.env.ANTHROPIC_API_KEY || '';
  if (!k) return null;
  if (k !== clientKey) { client = new Anthropic({ apiKey: k }); clientKey = k; }
  return client;
};
const available = () => !!process.env.ANTHROPIC_API_KEY;

const { cardText } = require('./cards');
const BCP47 = { vi: 'vi-VN', en: 'en-GB', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', th: 'th-TH', id: 'id-ID', ru: 'ru-RU', pt: 'pt-PT', it: 'it-IT', ar: 'ar', hi: 'hi-IN', ms: 'ms-MY', km: 'km-KH', lo: 'lo-LA' };
const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return 'Asia/Ho_Chi_Minh'; } };

// ================= Nội dung đưa cho AI =================
/** Dòng thời gian cuộc họp (chỉ nội dung chung: chat nhóm, lời nói, tệp) */
function timeline(session, messages) {
  const lines = [];
  for (const m of messages) {
    if (m.ts < session.startedAt || m.dm || m.deleted || m.type === 'system') continue;
    if (m.type === 'file') lines.push({ ts: m.ts, name: m.name, kind: 'file', text: `[${m.file?.name || 'file'}]${m.text ? ' ' + m.text : ''}`, lang: m.lang });
    else if (m.poll || m.quiz) lines.push({ ts: m.ts, name: m.name, kind: 'chat', text: cardText(m), lang: m.lang }); // điểm từng người không đưa vào biên bản
    else if (m.text?.trim()) lines.push({ ts: m.ts, name: m.name, kind: 'chat', text: m.text, lang: m.lang, tr: m.translations });
  }
  for (const s of session.speech || []) lines.push({ ts: s.ts, name: s.name, kind: 'voice', text: s.text, lang: s.lang });
  return lines.sort((a, b) => a.ts - b.ts);
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'summary', 'discussion', 'decisions', 'tasks', 'open_issues', 'next_steps'],
  properties: {
    title: { type: 'string', description: 'Short subject of the meeting' },
    summary: { type: 'string', description: '3-6 sentence executive summary' },
    discussion: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['topic', 'points'],
        properties: { topic: { type: 'string' }, points: { type: 'array', items: { type: 'string' } } },
      },
    },
    decisions: { type: 'array', items: { type: 'string' } },
    tasks: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['task', 'owner', 'deadline', 'due_date', 'priority', 'note'],
        properties: {
          task: { type: 'string' },
          owner: { type: 'string', description: 'Exact participant name, or empty string if nobody was assigned' },
          deadline: { type: 'string', description: 'Deadline as stated in the meeting, or empty string' },
          due_date: { type: 'string', description: 'The deadline as a calendar date YYYY-MM-DD (resolve relative dates like "Friday" against the meeting date), or empty string' },
          priority: { type: 'string', enum: ['high', 'medium', 'low'] },
          note: { type: 'string' },
        },
      },
    },
    open_issues: { type: 'array', items: { type: 'string' } },
    next_steps: { type: 'string', description: 'Next meeting / follow-up, or empty string' },
  },
};

/** AI lập biên bản bằng ngôn ngữ `lang` */
async function generate({ session, messages, title, lang }) {
  const c = ai();
  if (!c) throw Object.assign(new Error('noai'), { code: 'noai' });
  const lines = timeline(session, messages);
  if (!lines.length) throw Object.assign(new Error('empty'), { code: 'empty' });
  const tz = validTz(session.tz);
  const fmt = (ts) => new Date(ts).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const people = Object.values(session.participants || {}).map((p) => `- ${p.name}${p.role === 'host' ? ' (host / chair)' : p.role === 'cohost' ? ' (moderator)' : ''} — speaks ${LANG_NAMES[p.lang] || p.lang}`).join('\n');
  const body = lines.map((l) => `[${fmt(l.ts)}] ${l.name}${l.kind === 'voice' ? ' (spoken)' : l.kind === 'file' ? ' (shared file)' : ''}: ${l.text}`).join('\n');
  const target = LANG_NAMES[lang] || 'English';
  const system = [
    'You are a professional meeting secretary. You write formal, accurate meeting minutes from a multilingual meeting log (chat messages, speech captions and shared files).',
    `Write every field in ${target}, using formal business register suitable for an official minutes document. Translate content from other languages faithfully.`,
    'Rules:',
    '- Use only what is in the log. Never invent facts, numbers, names or deadlines.',
    '- Group the discussion by topic, in the order topics came up; each point is one concise sentence.',
    '- decisions: only things that were clearly agreed or decided.',
    '- tasks: every action item someone was asked to do or volunteered for. owner must be the exact participant name as listed (keep the original spelling); use an empty string when nobody was assigned. deadline exactly as stated (e.g. "Friday 20/12"), else empty string.',
    '- open_issues: questions or problems left unresolved.',
    '- Keep it concise: an empty array is fine when a section has no content. Ignore greetings and small talk.',
  ].join('\n');
  const day = new Date(session.startedAt).toLocaleDateString('en-CA', { timeZone: tz, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit' });
  const user = `Meeting: ${title || '(untitled)'}\nMeeting date: ${day}\nParticipants:\n${people}\n\nMeeting log (time zone ${tz}):\n${body}`;
  const req = {
    model: MODEL(), max_tokens: 16000,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
  };
  let res;
  try {
    // tự chuyển sang mô hình dự phòng nếu mô hình chính từ chối
    res = await c.beta.messages.create({ ...req, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    res = await c.messages.create(req);
  }
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('refused'), { code: 'refused' });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const data = JSON.parse(text);
  return { data, n: lines.length, at: Date.now(), lang };
}


// ================= Các lời gọi AI khác =================
/** Gọi Claude một lần; trả văn bản hoặc JSON (khi có schema). Tự chuyển mô hình dự phòng nếu bị từ chối. */
async function callClaude({ system, user, schema, effort = 'low', maxTokens = 8000 }) {
  const c = ai();
  if (!c) throw Object.assign(new Error('noai'), { code: 'noai' });
  const req = {
    model: MODEL(), max_tokens: maxTokens, system,
    messages: [{ role: 'user', content: user }],
    output_config: schema ? { effort, format: { type: 'json_schema', schema } } : { effort },
  };
  let res;
  try { res = await c.beta.messages.create({ ...req, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }); }
  catch (e) { if (!(e instanceof Anthropic.BadRequestError)) throw e; res = await c.messages.create(req); }
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('refused'), { code: 'refused' });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  return schema ? JSON.parse(text) : text;
}
const logLines = (lines, tz) => {
  const f = (ts) => new Date(ts).toLocaleString('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return lines.map((l) => `[${f(l.ts)}] ${l.name}${l.kind === 'voice' ? ' (spoken)' : l.kind === 'file' ? ' (shared file)' : ''}: ${l.text}`).join('\n');
};

/** Người vào trễ: tóm tắt những gì đã diễn ra trước khi họ vào */
async function catchup({ session, messages, title, lang, until }) {
  const lines = timeline(session, messages).filter((l) => l.ts <= until);
  if (lines.length < 2) throw Object.assign(new Error('empty'), { code: 'empty' });
  const tz = validTz(session.tz);
  const target = LANG_NAMES[lang] || 'English';
  const system = [
    `You brief a participant who just joined a meeting late. Write in ${target}.`,
    'Use only what is in the log. Never invent facts, numbers or decisions.',
    'Format: one opening sentence on what the meeting is about, then at most 6 short bullet lines starting with "• " covering what was discussed, what was decided (say who), and anything currently being debated or waiting for an answer.',
    'No headings, no markdown other than the bullets. Keep it under 120 words.',
  ].join('\n');
  const text = await callClaude({ system, user: `Meeting: ${title || '(untitled)'}\n\nLog so far (time zone ${tz}):\n${logLines(lines, tz)}`, effort: 'low', maxTokens: 4000 });
  return { text, n: lines.length };
}

/** Hỏi đáp dựa trên toàn bộ lịch sử phòng họp (chat, lời nói, biên bản, góp ý tài liệu) */
async function ask({ question, lang, title, tz, history, notes, minutesText }) {
  const target = LANG_NAMES[lang] || 'English';
  const z = validTz(tz);
  const system = [
    'You answer questions about a team\'s meeting room using only the records provided: chat and speech logs across several meetings, earlier minutes, and comments left on shared documents.',
    `Answer in ${target}, briefly and directly (at most about 120 words).`,
    'Quote who said or decided what and when (date and time) whenever the records show it.',
    'If the records do not contain the answer, say so plainly and suggest who in the log might know. Never guess or invent.',
  ].join('\n');
  const parts = [`Room: ${title || '(untitled)'}`, `Today: ${new Date().toLocaleDateString('en-CA', { timeZone: z, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit' })}`];
  if (minutesText) parts.push(`Earlier minutes:\n${minutesText}`);
  if (notes) parts.push(`Comments on shared documents:\n${notes}`);
  parts.push(`Chat and speech log (time zone ${z}):\n${logLines(history, z) || '(empty)'}`);
  parts.push(`Question: ${question}`);
  return callClaude({ system, user: parts.join('\n\n'), effort: 'medium', maxTokens: 6000 });
}

const REVIEW_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['line', 'kind', 'comment', 'replacement'],
        properties: {
          line: { type: 'integer', description: 'Index of the line in the document listing' },
          kind: { type: 'string', enum: ['comment', 'fix'] },
          comment: { type: 'string', description: 'The review note' },
          replacement: { type: 'string', description: 'For kind=fix: the full corrected text of that line; otherwise empty string' },
        },
      },
    },
  },
};
/** AI rà tài liệu trước buổi họp: trả danh sách góp ý gắn với từng dòng */
async function reviewDoc({ lines, lang, focus, glossary }) {
  const target = LANG_NAMES[lang] || 'English';
  const system = [
    'You are a careful reviewer preparing a document for a meeting (contracts, proposals, reports).',
    'You get the document as numbered lines. Find the issues that matter: errors in numbers, dates or names, inconsistencies between sections, ambiguous or risky wording, missing information, spelling or grammar mistakes.',
    'For a wording, spelling or number error that can be fixed inside one line, use kind "fix" and give the full corrected line in "replacement". For everything else use kind "comment".',
    `Write each comment in ${target}, one or two sentences, saying why it matters. Keep the replacement in the document's own language.`,
    'Give at most 12 items, most important first. Skip trivial style preferences. An empty list is fine for a clean document.',
    glossary ? `Company glossary (treat these terms as correct):\n${glossary}` : '',
  ].filter(Boolean).join('\n');
  const body = lines.map((l, i) => `${i}\t(p.${l.page}) ${l.text}`).join('\n');
  const user = `${focus ? `Reviewer focus: ${focus}\n\n` : ''}Document lines:\n${body}`;
  const out = await callClaude({ system, user, schema: REVIEW_SCHEMA, effort: 'medium', maxTokens: 12000 });
  return (out.items || []).filter((x) => Number.isInteger(x.line) && x.line >= 0 && x.line < lines.length).slice(0, 12);
}

// ================= Nhãn văn bản =================
const LABELS = {
  vi: {
    nation: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', motto: 'Độc lập - Tự do - Hạnh phúc', org: 'PHÒNG HỌP POLYMEET',
    docTitle: 'BIÊN BẢN CUỘC HỌP', re: 'V/v', dateLine: 'ngày {d} tháng {m} năm {y}',
    s1: 'THỜI GIAN, ĐỊA ĐIỂM, THÀNH PHẦN', start: 'Thời gian bắt đầu', end: 'Thời gian kết thúc', place: 'Địa điểm',
    placeVal: 'Họp trực tuyến trên PolyMeet (mã phòng {id})', chair: 'Chủ trì', secretary: 'Thư ký', secretaryVal: 'PolyMeet AI (tự động)',
    attendees: 'Thành phần tham dự', count: '{n} người',
    s2: 'NỘI DUNG CUỘC HỌP', summary: 'Tóm tắt', discussion: 'Nội dung thảo luận',
    s3: 'KẾT LUẬN', s4: 'PHÂN CÔNG NHIỆM VỤ', s5: 'VẤN ĐỀ CÒN TỒN ĐỌNG', s6: 'KẾ HOẠCH TIẾP THEO',
    no: 'STT', task: 'Nội dung công việc', owner: 'Người thực hiện', deadline: 'Thời hạn', priority: 'Ưu tiên', note: 'Ghi chú',
    high: 'Cao', medium: 'Trung bình', low: 'Thấp', unassigned: '(chưa phân công)', none: 'Không có.',
    closing: 'Cuộc họp kết thúc vào lúc {time} cùng ngày. Biên bản được PolyMeet AI lập tự động từ nội dung trao đổi trong cuộc họp và gửi đến các thành viên tham dự.',
    sign: '(Ký, ghi rõ họ tên)', inProgress: 'Cuộc họp đang diễn ra — bản tạm tính đến {time}.',
    mailSubject: 'Biên bản cuộc họp: {title}', mailIntro: 'Kính gửi anh/chị, PolyMeet gửi biên bản cuộc họp "{title}" ({date}). Bản Word đầy đủ được đính kèm.',
    mailFooter: 'Email gửi tự động từ PolyMeet vì bạn đã yêu cầu nhận biên bản.', host: 'chủ trì', mod: 'điều phối viên',
  },
  en: {
    nation: '', motto: '', org: 'POLYMEET MEETING ROOM',
    docTitle: 'MINUTES OF MEETING', re: 'Subject', dateLine: '{d}/{m}/{y}',
    s1: 'TIME, PLACE AND ATTENDEES', start: 'Start time', end: 'End time', place: 'Place',
    placeVal: 'Online meeting on PolyMeet (room {id})', chair: 'Chair', secretary: 'Minutes taken by', secretaryVal: 'PolyMeet AI (automatic)',
    attendees: 'Attendees', count: '{n} people',
    s2: 'MEETING CONTENT', summary: 'Summary', discussion: 'Discussion',
    s3: 'CONCLUSIONS', s4: 'ACTION ITEMS', s5: 'OPEN ISSUES', s6: 'NEXT STEPS',
    no: 'No.', task: 'Task', owner: 'Owner', deadline: 'Deadline', priority: 'Priority', note: 'Notes',
    high: 'High', medium: 'Medium', low: 'Low', unassigned: '(unassigned)', none: 'None.',
    closing: 'The meeting closed at {time} on the same day. These minutes were prepared automatically by PolyMeet AI from the meeting discussion and sent to the attendees.',
    sign: '(Signature and full name)', inProgress: 'Meeting in progress — draft as of {time}.',
    mailSubject: 'Meeting minutes: {title}', mailIntro: 'Hello, here are the minutes of the meeting "{title}" ({date}). The full Word document is attached.',
    mailFooter: 'Sent automatically by PolyMeet because you asked to receive the minutes.', host: 'chair', mod: 'moderator',
  },
};
const labelJobs = new Map();
async function labelsFor(lang) {
  if (LABELS[lang]) return LABELS[lang];
  if (!labelJobs.has(lang)) {
    const { nation, motto, ...rest } = LABELS.en;
    labelJobs.set(lang, translateDict(rest, lang).then((d) => (LABELS[lang] = { nation, motto, ...d })).catch(() => { labelJobs.delete(lang); return LABELS.en; }));
  }
  return labelJobs.get(lang);
}
const langName = (code, inLang) => { try { const n = new Intl.DisplayNames([BCP47[inLang] || 'en'], { type: 'language' }).of(code === 'zh' ? 'zh-Hans' : code); return n ? n[0].toLocaleUpperCase(BCP47[inLang] || 'en') + n.slice(1) : code; } catch { return LANG_NAMES[code] || code; } };
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v[k] ?? ''));

// ================= File Word =================
// Bố cục theo thể thức văn bản hành chính (Nghị định 30/2020/NĐ-CP): khổ A4, lề trên/dưới 2 cm,
// trái 3 cm, phải 1,5 cm; Times New Roman 13–14; quốc hiệu, tiêu ngữ; tên loại văn bản; chữ ký.
const FONT = 'Times New Roman';
const SZ = 26; // 13pt
const cm = (v) => Math.round(v * 567);
const run = (text, o = {}) => new TextRun({ text: String(text ?? ''), font: FONT, size: o.size || SZ, bold: o.bold, italics: o.italics, underline: o.underline ? {} : undefined, allCaps: o.caps });
const para = (children, o = {}) => new Paragraph({
  children: Array.isArray(children) ? children : [run(children, o)],
  alignment: o.align || AlignmentType.JUSTIFIED,
  spacing: { before: o.before ?? 0, after: o.after ?? 100, line: 300 },
  indent: o.indent ? { firstLine: cm(1) } : o.left ? { left: cm(o.left), hanging: o.hanging ? cm(o.hanging) : undefined } : undefined,
  keepNext: o.keepNext,
});
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };
const cell = (children, o = {}) => new TableCell({
  children: Array.isArray(children) ? children : [children],
  width: o.w ? { size: o.w, type: WidthType.PERCENTAGE } : undefined,
  verticalAlign: o.v || VerticalAlign.TOP,
  shading: o.shade ? { fill: o.shade } : undefined,
  margins: o.pad === false ? undefined : { top: 60, bottom: 60, left: 100, right: 100 },
  borders: o.borders,
});

async function buildDocx({ minutes, meta, lang }) {
  const L = await labelsFor(lang);
  const d = minutes?.data || {};
  const tz = validTz(meta.tz);
  const loc = BCP47[lang] || 'en-GB';
  const dt = (ts) => new Date(ts).toLocaleString(loc, { timeZone: tz, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  const tm = (ts) => new Date(ts).toLocaleTimeString(loc, { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(meta.startedAt));
  const P = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const C = AlignmentType.CENTER;

  // Quốc hiệu, tiêu ngữ (bản tiếng Việt) hoặc tên đơn vị
  const left = [para([run(L.org, { bold: true, size: 24 })], { align: C, after: 0 }), para([run(meta.title || '', { size: 24 })], { align: C, after: 0 }), para([run('———', { size: 20 })], { align: C, after: 0 })];
  const right = L.nation
    ? [para([run(L.nation, { bold: true, size: 24 })], { align: C, after: 0 }), para([run(L.motto, { bold: true, size: 26 })], { align: C, after: 0 }), para([run('———————', { size: 20 })], { align: C, after: 80 }),
      para([run(fill(L.dateLine, { d: P.day, m: P.month, y: P.year }), { italics: true })], { align: C, after: 0 })]
    : [para([run(fill(L.dateLine, { d: P.day, m: P.month, y: P.year }), { italics: true })], { align: AlignmentType.RIGHT, after: 0 })];
  const header = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders,
    rows: [new TableRow({ children: [cell(left, { w: 42, borders: noBorders }), cell(right, { w: 58, borders: noBorders })] })],
  });

  const heading = (roman, text) => para([run(`${roman}. ${text}`, { bold: true })], { before: 200, after: 100, keepNext: true, align: AlignmentType.LEFT });
  const sub = (text) => para([run(text, { bold: true, italics: true })], { before: 80, after: 60, keepNext: true, align: AlignmentType.LEFT });
  const bullet = (text) => para([run(`- ${text}`)], { left: 1, hanging: 0.4 });
  const list = (arr) => (arr?.length ? arr.map(bullet) : [para([run(L.none, { italics: true })], { indent: true })]);
  const kv = (k, v) => para([run(`${k}: `, { bold: true }), run(v)], { indent: true, after: 60 });

  const people = Object.values(meta.participants || {});
  const host = people.find((p) => p.role === 'host');
  const body = [
    header,
    para([run(L.docTitle, { bold: true, size: 28 })], { align: C, before: 360, after: 40 }),
    para([run(`${L.re}: ${d.title || meta.title || ''}`, { bold: true })], { align: C, after: 240 }),
  ];
  if (!meta.endedAt) body.push(para([run(fill(L.inProgress, { time: tm(Date.now()) }), { italics: true, size: 22 })], { align: C, after: 160 }));

  body.push(heading('I', L.s1),
    kv(L.start, dt(meta.startedAt)),
    ...(meta.endedAt ? [kv(L.end, dt(meta.endedAt))] : []),
    kv(L.place, fill(L.placeVal, { id: meta.roomId })),
    kv(L.chair, host?.name || '—'),
    kv(L.secretary, L.secretaryVal),
    kv(L.attendees, fill(L.count, { n: people.length })),
    ...people.map((p) => bullet(`${p.name}${p.role === 'host' ? ` (${L.host})` : p.role === 'cohost' ? ` (${L.mod})` : ''} — ${langName(p.lang, lang)}`)));

  body.push(heading('II', L.s2), sub(`1. ${L.summary}`), para([run(d.summary || L.none)], { indent: true }), sub(`2. ${L.discussion}`));
  if (d.discussion?.length) {
    d.discussion.forEach((topic, i) => {
      body.push(para([run(`2.${i + 1}. ${topic.topic}`, { bold: true })], { left: 0.5, after: 60, keepNext: true }));
      (topic.points || []).forEach((pt) => body.push(bullet(pt)));
    });
  } else body.push(para([run(L.none, { italics: true })], { indent: true }));

  body.push(heading('III', L.s3), ...list(d.decisions));

  body.push(heading('IV', L.s4));
  const tasks = d.tasks || [];
  if (tasks.length) {
    const th = (t, w) => cell(para([run(t, { bold: true, size: 24 })], { align: C, after: 0 }), { w, shade: 'E7EEF7', v: VerticalAlign.CENTER });
    const td = (t, w, o = {}) => cell(para([run(t, { size: 24, italics: o.i })], { align: o.align || AlignmentType.LEFT, after: 0 }), { w });
    body.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ tableHeader: true, height: { value: 400, rule: HeightRule.ATLEAST }, children: [th(L.no, 7), th(L.task, 37), th(L.owner, 17), th(L.deadline, 14), th(L.priority, 11), th(L.note, 14)] }),
        ...tasks.map((x, i) => new TableRow({ cantSplit: true, children: [
          td(String(i + 1), 7, { align: C }), td(x.task, 37), td(x.owner || L.unassigned, 17, { i: !x.owner }), td(x.deadline || '—', 14, { align: C }),
          td(L[x.priority] || x.priority || '', 11, { align: C }), td(x.note || '', 14),
        ] })),
      ],
    }));
  } else body.push(para([run(L.none, { italics: true })], { indent: true }));

  body.push(heading('V', L.s5), ...list(d.open_issues));
  if (d.next_steps) body.push(heading('VI', L.s6), para([run(d.next_steps)], { indent: true }));
  if (meta.endedAt) body.push(para([run(fill(L.closing, { time: tm(meta.endedAt) }), { italics: true })], { indent: true, before: 200 }));

  // Chữ ký
  const sig = (role, name) => [para([run(role.toUpperCase(), { bold: true })], { align: C, after: 0 }), para([run(L.sign, { italics: true, size: 22 })], { align: C, after: 900 }), para([run(name, { bold: true })], { align: C, after: 0 })];
  body.push(para(''), new Table({
    width: { size: 100, type: WidthType.PERCENTAGE }, borders: noBorders,
    rows: [new TableRow({ cantSplit: true, children: [cell(sig(L.secretary, 'PolyMeet AI'), { w: 50, borders: noBorders }), cell(sig(L.chair, host?.name || ''), { w: 50, borders: noBorders })] })],
  }));

  const doc = new Document({
    creator: 'PolyMeet', title: `${L.docTitle} - ${meta.title || meta.roomId}`,
    styles: { default: { document: { run: { font: FONT, size: SZ } } } },
    sections: [{
      properties: { page: { size: { width: cm(21), height: cm(29.7) }, margin: { top: cm(2), bottom: cm(2), left: cm(3), right: cm(1.5) } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: C, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 22 })] })] }) },
      children: body,
    }],
  });
  return Packer.toBuffer(doc);
}

/** Bản HTML gọn để gửi trong email */
async function toHtml({ minutes, meta, lang }) {
  const L = await labelsFor(lang);
  const d = minutes?.data || {};
  const e = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const ul = (a) => (a?.length ? `<ul>${a.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : `<p><i>${e(L.none)}</i></p>`);
  const tz = validTz(meta.tz);
  const date = new Date(meta.startedAt).toLocaleString(BCP47[lang] || 'en-GB', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' });
  const tasks = (d.tasks || []).length
    ? `<table cellpadding="6" style="border-collapse:collapse;width:100%;font-size:14px" border="1"><tr style="background:#e7eef7"><th>${e(L.no)}</th><th>${e(L.task)}</th><th>${e(L.owner)}</th><th>${e(L.deadline)}</th></tr>${d.tasks.map((x, i) => `<tr><td align="center">${i + 1}</td><td>${e(x.task)}</td><td>${e(x.owner || L.unassigned)}</td><td>${e(x.deadline || '—')}</td></tr>`).join('')}</table>`
    : `<p><i>${e(L.none)}</i></p>`;
  return `<div style="font-family:Arial,sans-serif;max-width:680px;color:#1f2937;line-height:1.5">
<p>${e(fill(L.mailIntro, { title: meta.title || meta.roomId, date }))}</p>
<h2 style="color:#1e3a8a;margin-bottom:4px">${e(L.docTitle)}</h2><p style="margin-top:0"><b>${e(d.title || meta.title || '')}</b></p>
<h3>${e(L.summary)}</h3><p>${e(d.summary || L.none)}</p>
<h3>${e(L.s3)}</h3>${ul(d.decisions)}
<h3>${e(L.s4)}</h3>${tasks}
<h3>${e(L.s5)}</h3>${ul(d.open_issues)}
<p style="color:#6b7280;font-size:12px;margin-top:24px">${e(L.mailFooter)}</p></div>`;
}

// ================= Gửi email =================
// Hỗ trợ: Brevo (API, miễn phí 300 thư/ngày, chỉ cần xác minh 1 địa chỉ gửi), Resend (API), hoặc SMTP.
// Gói Free của Render chặn cổng SMTP -> trên Render dùng Brevo hoặc Resend.
function mailProvider() {
  if (process.env.GMAIL_SCRIPT_URL) return 'gmail';
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  if (process.env.SMTP_HOST) return 'smtp';
  return null;
}
function sender() {
  const raw = process.env.MAIL_FROM || process.env.SMTP_USER || '';
  const m = raw.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1] || 'PolyMeet', email: m[2] } : { name: 'PolyMeet', email: raw.trim() };
}
const EMAIL_RE = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,190}\.[a-z]{2,24}$/i;
async function sendMail({ to, subject, html, attachments = [] }) {
  const p = mailProvider();
  if (!p) throw Object.assign(new Error('nomail'), { code: 'nomail' });
  const from = sender();
  if (p === 'gmail') return viaGmailScript({ to, subject, html, attachments, name: from.name });
  if (!from.email) throw Object.assign(new Error('MAIL_FROM chưa được đặt'), { code: 'nomail' });
  if (p === 'brevo') {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: from, to: [{ email: to }], subject, htmlContent: html, attachment: attachments.map((a) => ({ name: a.filename, content: a.content.toString('base64') })) }),
    });
    if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  if (p === 'resend') {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: `${from.name} <${from.email}>`, to: [to], subject, html, attachments: attachments.map((a) => ({ filename: a.filename, content: a.content.toString('base64') })) }),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const tr = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
  await tr.sendMail({ from: `${from.name} <${from.email}>`, to, subject, html, attachments });
}

/** Gửi qua Gmail của chính chủ hệ thống bằng Google Apps Script (không cần đăng ký dịch vụ email) */
async function viaGmailScript({ to, subject, html, attachments, name }) {
  const r = await fetch(process.env.GMAIL_SCRIPT_URL, {
    method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, redirect: 'follow',
    body: JSON.stringify({ secret: process.env.GMAIL_SCRIPT_SECRET || '', to, subject, html, name,
      attachments: attachments.map((a) => ({ name: a.filename, type: a.contentType || 'application/octet-stream', content: Buffer.from(a.content).toString('base64') })) }),
  });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok || !j || !j.ok) {
    const why = j?.error === 'secret' ? 'mã bí mật trong script không khớp (hãy copy lại script ở trang /admin)'
      : /<html/i.test(text) ? 'link script chưa đúng hoặc chưa đặt "Ai có quyền truy cập: Bất kỳ ai"' : (j?.error || text.slice(0, 200));
    throw new Error(`Gmail script ${r.status}: ${why}`);
  }
}
function gmailScript(secret) {
  return `// PolyMeet: gửi biên bản cuộc họp bằng Gmail của bạn
var SECRET = '${secret}';

function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  if (d.secret !== SECRET) return reply({ ok: false, error: 'secret' });
  var files = (d.attachments || []).map(function (a) {
    return Utilities.newBlob(Utilities.base64Decode(a.content), a.type, a.name);
  });
  MailApp.sendEmail({ to: d.to, subject: d.subject, htmlBody: d.html, name: d.name || 'PolyMeet', attachments: files });
  return reply({ ok: true, left: MailApp.getRemainingDailyQuota() });
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Bấm Chạy hàm này 1 lần để cấp quyền gửi mail
function thuGuiMail() {
  MailApp.sendEmail(Session.getActiveUser().getEmail(), 'PolyMeet: đã kết nối Gmail', 'Gmail của bạn đã sẵn sàng gửi biên bản cuộc họp.');
}
`;
}

/** Toàn bộ nội dung cuộc họp dạng văn bản (lưu trữ / gửi admin) */
function transcriptText(archive) {
  const tz = validTz(archive.tz);
  const f = (ts) => new Date(ts).toLocaleString('vi-VN', { timeZone: tz });
  const out = [`${archive.title || archive.roomId} — PolyMeet`, `${f(archive.startedAt)} → ${f(archive.endedAt)}`, `Thành viên: ${Object.values(archive.participants).map((p) => p.name).join(', ')}`, ''];
  const items = [
    ...archive.messages.map((m) => ({ ts: m.ts, line: m.type === 'system' ? `   · ${m.name} ${m.kind === 'join' ? 'vào phòng' : 'rời phòng'}`
      : `${m.dm ? `[riêng → ${m.toName}] ` : ''}${m.name}: ${m.deleted ? '(đã xoá)' : m.type === 'file' ? `[tệp] ${m.file?.name || ''} ${m.text || ''}` : cardText(m, archive.quizLog?.[m.id])}` })),
    ...(archive.speech || []).map((s) => ({ ts: s.ts, line: `${s.name} (nói): ${s.text}` })),
  ].sort((a, b) => a.ts - b.ts);
  for (const it of items) out.push(`[${new Date(it.ts).toLocaleTimeString('vi-VN', { timeZone: tz })}] ${it.line}`);
  return out.join('\n');
}

module.exports = { gmailScript, available, generate, catchup, ask, reviewDoc, buildDocx, toHtml, sendMail, mailProvider, labelsFor, fill, EMAIL_RE, transcriptText, timeline, validTz };
