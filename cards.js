// Bình chọn và bài trắc nghiệm trong chat nhóm.
// - Bình chọn: mọi dữ liệu nằm ngay trong tin nhắn (ai chọn gì là công khai).
// - Trắc nghiệm: tin nhắn chỉ mang phần công khai; câu hỏi, đáp án và bài làm nằm ở room.quiz, không bao giờ phát cho cả phòng.
//   Câu hỏi chỉ gửi cho người đã bấm Bắt đầu, đáp án đúng chỉ gửi cho chủ phòng / người ra đề
//   (hoặc người đã nộp, nếu chủ phòng cho xem lại). Máy chủ giữ giờ và chấm điểm.
const LATE = 3000; // chừa cho mạng chậm: bài nộp đúng lúc hết giờ vẫn được nhận
const uniqInts = (a, n) => [...new Set((Array.isArray(a) ? a : []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < n).sort((x, y) => x - y);

module.exports = function makeCards({ io, rt, rooms, clip, saveRoom, detectLang, translateList, ctxFor, LANG_NAMES }) {
  const toUid = (r, uid, ev, data) => { for (const u of rt(r.id).users.values()) if (u.uid === uid) io.to(u.id).emit(ev, data); };
  const isBoss = (u, m) => u.role === 'host' || u.uid === m.uid;
  const toBoss = (r, m, ev, data) => { for (const u of rt(r.id).users.values()) if (isBoss(u, m)) io.to(u.id).emit(ev, data); };
  const opts = (a, max) => (Array.isArray(a) ? a : []).slice(0, max).map((x) => clip(x, 200).trim());

  // ---------- dựng ----------
  function poll(d = {}) {
    const q = clip(d.q, 300).trim(), o = opts(d.opts, 12).filter(Boolean);
    if (!q || o.length < 2) return null;
    return { text: q, poll: { opts: o, multi: !!d.multi, votes: {}, closed: false, tr: {} } };
  }
  function quiz(d = {}) {
    const qs = [];
    for (const x of (Array.isArray(d.qs) ? d.qs : []).slice(0, 50)) {
      const q = clip(x?.q, 600).trim(), all = opts(x?.opts, 8), key = uniqInts(x?.key, all.length);
      // bỏ phương án để trống rồi đánh số lại đáp án
      const keep = all.map((t, i) => (t ? i : -1)).filter((i) => i >= 0), k2 = key.map((i) => keep.indexOf(i)).filter((i) => i >= 0);
      if (!q || keep.length < 2 || !k2.length) return null;
      qs.push({ q, opts: keep.map((i) => all[i]), key: k2, pts: Math.min(100, Math.max(1, Math.round(Number(x.pts)) || 1)) });
    }
    const title = clip(d.title, 200).trim();
    if (!qs.length || !title) return null;
    const total = qs.reduce((s, x) => s + x.pts, 0);
    const sec = Math.min(6 * 3600, Math.max(0, Math.round(Number(d.sec)) || 0));
    return {
      text: title,
      quiz: { n: qs.length, total, pass: Math.min(total, Math.max(0, Math.round(Number(d.pass)) || 0)), sec: sec && Math.max(5, sec), mode: d.mode === 'form' ? 'form' : 'chat', review: !!d.review, done: 0, closed: false },
      secret: { qs, tr: {}, at: {} },
    };
  }

  // ---------- dịch ----------
  const jobs = new Map();
  const listOf = (r, m) => (m.poll ? m.poll.opts : r.quiz?.[m.id]?.qs.flatMap((x) => [x.q, ...x.opts]));
  /** Bản dịch danh sách chữ của thẻ sang một ngôn ngữ (dịch một lần, giữ lại dùng chung) */
  function tr(r, m, lang) {
    const src = m.src || m.lang, list = listOf(r, m);
    if (!list || lang === src || !LANG_NAMES[lang]) return Promise.resolve(list);
    const store = m.poll ? m.poll.tr : r.quiz[m.id].tr;
    if (store[lang]) return Promise.resolve(store[lang]);
    const k = `${m.id}|${lang}`;
    if (!jobs.has(k)) {
      jobs.set(k, translateList(list, src, lang, { context: [ctxFor(r), `Options and questions of: ${m.text}`].filter(Boolean).join('\n\n') })
        .then((out) => { store[lang] = out; saveRoom(r); return out; })
        .finally(() => jobs.delete(k)));
    }
    return jobs.get(k);
  }
  async function afterPost(r, m, langs) {
    m.src = await detectLang([m.text, ...listOf(r, m)].join('\n').slice(0, 1500), m.lang).catch(() => m.lang);
    if (m.deleted) return;
    if (m.src !== m.lang) io.to(r.id).emit('chat-src', { id: m.id, src: m.src });
    for (const l of new Set([...langs, m.lang])) {
      if (l === m.src) continue;
      tr(r, m, l).then((o) => { if (m.poll && !m.deleted) io.to(r.id).emit('poll-tr', { id: m.id, lang: l, opts: o }); }, () => {});
    }
  }

  // ---------- bình chọn ----------
  function vote(r, m, me, c) {
    if (!m?.poll || m.deleted) return { error: 'gone' };
    if (m.poll.closed) return { error: 'closed' };
    let v = uniqInts(c, m.poll.opts.length); if (!m.poll.multi) v = v.slice(0, 1);
    if (v.length) m.poll.votes[me.uid] = { n: me.name, c: me.color, v }; else delete m.poll.votes[me.uid];
    saveRoom(r);
    io.to(r.id).emit('poll', { id: m.id, uid: me.uid, vote: m.poll.votes[me.uid] || null });
    return { ok: true };
  }

  // ---------- trắc nghiệm ----------
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const left = (a) => (a.end ? Math.max(0, a.end - Date.now()) : null);
  const stateOf = (a) => (a.done ? { st: 'done', score: a.score, right: a.right, used: a.done - a.start, late: !!a.late } : { st: 'doing', left: left(a) });
  const row = (a) => ({ uid: a.uid, name: a.n, color: a.c, start: a.start, ...stateOf(a) });
  function finish(r, m, a, late = false) {
    const qz = r.quiz[m.id];
    const ok = qz.qs.map((q, i) => same(a.ans[i] || [], q.key));
    a.right = ok.filter(Boolean).length; a.score = qz.qs.reduce((s, q, i) => s + (ok[i] ? q.pts : 0), 0);
    a.done = late && a.end ? Math.min(Date.now(), a.end) : Date.now(); a.late = late;
    m.quiz.done = Object.values(qz.at).filter((x) => x.done).length;
    saveRoom(r);
    toUid(r, a.uid, 'quiz-mine', { id: m.id, me: stateOf(a) });
    toBoss(r, m, 'quiz-row', { id: m.id, row: row(a) });
    io.to(r.id).emit('quiz-stat', { id: m.id, done: m.quiz.done });
  }
  const cleanAns = (qz, ans) => qz.qs.map((q, i) => { const v = uniqInts(ans?.[i], q.opts.length); return q.key.length > 1 ? v : v.slice(0, 1); });
  const pack = (qz, list) => { let i = 0; return qz.qs.map((q) => ({ q: list[i++], opts: q.opts.map(() => list[i++]), multi: q.key.length > 1, pts: q.pts })); };
  async function open(r, m, me) {
    const qz = m?.quiz && r.quiz?.[m.id]; if (!qz || m.deleted) return { error: 'gone' };
    if (isBoss(me, m)) return { error: 'boss' };
    let a = qz.at[me.uid];
    if (!a && m.quiz.closed) return { error: 'closed' };
    // dịch xong rồi mới bấm giờ: thời gian chờ dịch không tính vào bài của người làm
    const list = a?.done ? null : await tr(r, m, me.lang).catch(() => listOf(r, m));
    if (!a) a = qz.at[me.uid]; // bấm hai lần liền nhau
    if (!a) {
      if (m.quiz.closed || m.deleted) return { error: 'closed' };
      const now = Date.now();
      a = qz.at[me.uid] = { uid: me.uid, n: me.name, c: me.color, start: now, end: m.quiz.sec ? now + m.quiz.sec * 1000 : 0, ans: [] };
      saveRoom(r); toBoss(r, m, 'quiz-row', { id: m.id, row: row(a) });
    }
    if (a.done) return { me: stateOf(a) };
    return { me: stateOf(a), ans: a.ans, qs: pack(qz, list) };
  }
  function save(r, m, me, ans, submit) {
    const qz = m?.quiz && r.quiz?.[m.id], a = qz?.at[me.uid]; if (!a || m.deleted) return { error: 'gone' };
    if (a.done) return { me: stateOf(a) };
    if (a.end && Date.now() > a.end + LATE) { finish(r, m, a, true); return { me: stateOf(a) }; }
    a.ans = cleanAns(qz, ans);
    if (submit) finish(r, m, a, !!a.end && Date.now() >= a.end - 500); else saveRoom(r);
    return { me: stateOf(a) };
  }
  /** Đáp án để xem lại: chủ phòng / người ra đề xem mọi lúc; người làm xem sau khi nộp nếu được phép */
  async function review(r, m, me) {
    const qz = m?.quiz && r.quiz?.[m.id]; if (!qz || m.deleted) return { error: 'gone' };
    const boss = isBoss(me, m), a = qz.at[me.uid];
    if (!boss && !(a?.done && m.quiz.review)) return { error: 'no' };
    const qs = pack(qz, await tr(r, m, me.lang).catch(() => listOf(r, m))).map((q, i) => ({ ...q, key: qz.qs[i].key }));
    if (!boss) return { qs, ans: a.ans };
    const done = Object.values(qz.at).filter((x) => x.done);
    qs.forEach((q, i) => { q.ok = done.filter((x) => same(x.ans[i] || [], q.key)).length; });
    return { qs, rows: Object.values(qz.at).map(row), done: done.length };
  }
  function close(r, m, by) {
    const c = m && !m.deleted && (m.poll || m.quiz); if (!c || c.closed) return;
    if (!(by.role === 'host' || by.role === 'cohost' || by.uid === m.uid)) return;
    c.closed = true;
    if (m.quiz && r.quiz?.[m.id]) for (const a of Object.values(r.quiz[m.id].at)) if (!a.done) finish(r, m, a, true);
    saveRoom(r); io.to(r.id).emit('card-closed', { id: m.id });
  }
  const mine = (r, uid) => Object.fromEntries(Object.entries(r.quiz || {}).filter(([, q]) => q.at[uid]).map(([id, q]) => [id, stateOf(q.at[uid])]));
  const drop = (r, m) => { if (m.poll) m.poll = null; if (m.quiz) m.quiz = null; if (r.quiz) delete r.quiz[m.id]; };
  // hết giờ mà chưa nộp (đóng trình duyệt, mất mạng): chấm theo những câu đã chọn
  setInterval(() => {
    const now = Date.now();
    for (const r of rooms.values()) for (const [id, qz] of Object.entries(r.quiz || {})) {
      for (const a of Object.values(qz.at)) if (!a.done && a.end && now > a.end + LATE) { const m = r.messages.find((x) => x.id === id); if (m?.quiz) finish(r, m, a, true); }
    }
  }, 1000).unref();

  /** Kết quả từng người của mọi bài trong danh sách tin: chỉ dùng cho quản trị và lưu trữ */
  const logOf = (r, messages) => {
    const out = {};
    for (const m of messages) { const qz = m.quiz && r.quiz?.[m.id]; if (qz) out[m.id] = Object.values(qz.at).map((a) => ({ name: a.n, done: !!a.done, score: a.score ?? null, total: m.quiz.total, pass: m.quiz.pass ? (a.score || 0) >= m.quiz.pass : null })); }
    return out;
  };
  return { poll, quiz, afterPost, tr, vote, open, save, review, close, mine, drop, logOf };
};

/** Một dòng chữ mô tả thẻ, không phụ thuộc ngôn ngữ giao diện (biên bản, lưu trữ, trang quản trị) */
module.exports.cardText = (m, log) => {
  if (m.poll) return `📊 ${m.text} · ${m.poll.opts.map((o, i) => { const w = Object.values(m.poll.votes).filter((v) => v.v.includes(i)).map((v) => v.n); return `${o}: ${w.length}${w.length ? ` (${w.join(', ')})` : ''}`; }).join(' · ')}`;
  if (m.quiz) return `📝 ${m.text}${log?.length ? ` · ${log.map((x) => `${x.name}: ${x.done ? `${x.score}/${x.total}${x.pass == null ? '' : x.pass ? ' ✓' : ' ✗'}` : '…'}`).join(' · ')}` : ''}`;
  return m.text || '';
};
