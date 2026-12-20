// Bình chọn và bài trắc nghiệm trong chat nhóm (phần giao diện). Máy chủ giữ đáp án, tính giờ và chấm điểm.
window.PMCards = function (c) {
  const { S, h, t, icon, socket, toast, avatar, openSheet, closeSheet, amMod, isMine, repaint, openChatAt } = c;
  const ico = (n) => h('span', { class: 'ci', html: icon(n) });
  const btn = (label, fn, cls = '') => h('button', { class: `btn sm ${cls}`, type: 'button', onclick: (e) => { e.stopPropagation(); fn(e); } }, label);
  const ask = (ev, p) => new Promise((ok) => socket.timeout(20000).emit(ev, p, (e, r) => ok(e ? { error: 'timeout' } : r || {})));
  const src = (m) => m.src || m.lang;
  const isBoss = (m) => S.me?.role === 'host' || isMine(m);
  const sheetBody = () => document.querySelector('#sheetBody');
  const run = new Map(); // bài đang làm: id -> { qs, ans, i, end, lang, busy }
  const asked = new Set(), seen = new Map();
  let board = null, form = null; // bảng kết quả / trang làm bài đang mở

  // ================= Bình chọn =================
  function pollOpts(m) {
    const p = m.poll;
    if (src(m) === S.lang) return p.opts;
    if (p.tr?.[S.lang]) return p.tr[S.lang];
    const k = `${m.id}|${S.lang}`;
    if (!asked.has(k)) {
      asked.add(k);
      // máy chủ tự gửi bản dịch ngay sau khi đăng; chỉ hỏi khi vào trễ hoặc vừa đổi ngôn ngữ
      setTimeout(async () => {
        if (p.tr?.[S.lang]) return;
        const r = await ask('poll-tr', { id: m.id }); asked.delete(k);
        if (r.opts && r.lang) { (p.tr ||= {})[r.lang] = r.opts; repaint(m); }
      }, Date.now() - m.ts < 4000 ? 2500 : 300);
    }
    return p.opts;
  }
  // câu hỏi / tên bài: dịch như tin nhắn thường, bản gốc hiện nhỏ bên dưới
  function question(m) {
    const tx = c.displayText(m);
    if (tx == null) c.requestTranslation(m);
    return h('div', { class: 'cx-q' }, tx ?? m.text, src(m) !== S.lang && tx != null && tx !== m.text ? h('span', { class: 'orig' }, m.text) : '');
  }
  function pollCard(m) {
    const p = m.poll, names = pollOpts(m), votes = Object.entries(p.votes), my = p.votes[S.me?.uid]?.v || [], n = votes.length;
    const cnt = p.opts.map((_, i) => votes.filter(([, v]) => v.v.includes(i)));
    const best = Math.max(0, ...cnt.map((x) => x.length)), old = seen.get(m.id) || [];
    const pct = cnt.map((x) => (n ? Math.round((x.length / n) * 100) : 0));
    seen.set(m.id, pct);
    const pick = (i) => {
      if (p.closed) return;
      const v = my.includes(i) ? my.filter((x) => x !== i) : p.multi ? [...my, i] : [i];
      if (v.length) p.votes[S.me.uid] = { n: S.me.name, c: S.me.color, v }; else delete p.votes[S.me.uid];
      repaint(m);
      ask('poll-vote', { id: m.id, c: v }).then((r) => { if (r.error) toast(t(r.error === 'closed' ? 'pl.ended' : 'qz.fail')); });
    };
    const rows = p.opts.map((_, i) => {
      const was = old[i] || 0, who = cnt[i].map(([, v]) => v), on = my.includes(i);
      // thanh đầy chạy từ mức cũ tới mức mới
      const fill = h('i', { class: 'pl-fill', style: `transform:scaleX(${was / 100})` });
      if (was !== pct[i]) requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.transform = `scaleX(${pct[i] / 100})`; }));
      return h('button', {
        class: `pl-opt${on ? ' my' : ''}${p.closed && best && who.length === best ? ' best' : ''}${was < pct[i] ? ' up' : ''}`,
        type: 'button', role: p.multi ? 'checkbox' : 'radio', 'aria-checked': String(on), disabled: p.closed ? '' : null,
        onclick: (e) => { e.stopPropagation(); pick(i); },
      },
      fill, h('span', { class: `tick${p.multi ? ' sq' : ''}`, html: on ? icon('check') : '' }), h('span', { class: 'tx' }, names[i] ?? p.opts[i]),
      h('span', { class: 'who', title: who.map((v) => v.n).join(', ') }, ...who.slice(0, 4).map((v) => avatar({ name: v.n, color: v.c }, 'xs')), who.length > 4 ? h('em', {}, `+${who.length - 4}`) : ''),
      h('b', {}, String(who.length)));
    });
    return h('div', { class: 'card-x poll' },
      h('div', { class: 'cx-h' }, ico('poll'), h('span', {}, t('pl.title')), h('em', {}, t(p.closed ? 'pl.ended' : p.multi ? 'pl.many' : 'pl.one'))),
      question(m), h('div', { class: 'pl-list' }, ...rows),
      h('div', { class: 'cx-f' }, h('span', {}, n ? t('pl.voted', { n }) : t('pl.none')),
        n ? btn(t('pl.who'), () => whoSheet(m)) : '',
        !p.closed && (isMine(m) || amMod()) ? btn(t('pl.end'), () => { if (confirm(t('pl.endAsk'))) socket.emit('card-close', { id: m.id }); }) : ''));
  }
  function whoSheet(m) {
    const names = pollOpts(m);
    openSheet(t('pl.who'), h('div', { class: 'cx-q' }, c.displayText(m) ?? m.text), ...m.poll.opts.map((_, i) => {
      const who = Object.values(m.poll.votes).filter((v) => v.v.includes(i));
      return h('section', {}, h('h4', {}, `${names[i]} (${who.length})`),
        h('div', { class: 'pl-who' }, ...(who.length ? who.map((v) => h('span', { class: 'pl-p' }, avatar({ name: v.n, color: v.c }, 'xs'), v.n)) : [h('span', { class: 'hint' }, t('pl.none'))])));
    }));
  }

  // ================= Trắc nghiệm: thẻ trong chat =================
  const dur = (s) => [s >= 60 ? `${Math.floor(s / 60)} ${t('qz.min')}` : '', s % 60 ? `${s % 60} ${t('qz.sec')}` : ''].filter(Boolean).join(' ');
  function clock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000)), p = (x) => String(x).padStart(2, '0');
    return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
  }
  const timer = (id) => { const w = run.get(id); return w?.end ? h('span', { class: 'qz-clock', 'data-qt': id }, h('span', { html: icon('clock') }), h('b', {}, clock(w.end - Date.now()))) : ''; };
  const badge = (z, score) => (z.pass ? h('span', { class: `qz-badge ${score >= z.pass ? 'ok' : 'no'}` }, t(score >= z.pass ? 'qz.passed' : 'qz.failed')) : '');
  function quizCard(m) {
    const z = m.quiz, me = S.quiz?.[m.id], w = run.get(m.id), doing = me?.st === 'doing' && w?.qs;
    const facts = [t('qz.nq', { n: z.n }), z.sec ? dur(z.sec) : t('qz.noTime'), z.pass ? t('qz.passAt', { p: z.pass, n: z.total }) : ''].filter(Boolean);
    const box = h('div', { class: 'card-x quiz' },
      h('div', { class: 'cx-h' }, ico('quiz'), h('span', {}, t('qz.title')), z.closed ? h('em', {}, t('pl.ended')) : doing ? timer(m.id) : ''),
      question(m), h('ul', { class: 'qz-facts' }, ...facts.map((x) => h('li', {}, x))));
    if (isBoss(m)) {
      box.append(h('div', { class: 'cx-f' }, h('span', {}, t('qz.done', { n: z.done || 0 })), btn(t('qz.results'), () => openBoard(m), 'accent'),
        !z.closed ? btn(t('qz.end'), () => { if (confirm(t('qz.endAsk'))) socket.emit('card-close', { id: m.id }); }) : ''));
    } else if (me?.st === 'done') {
      box.append(h('div', { class: 'qz-score' }, h('b', {}, t('qz.score', { s: me.score, n: z.total })), badge(z, me.score)),
        h('div', { class: 'cx-f' }, h('span', {}, t('qz.rightN', { s: me.right, n: z.n })), z.review ? btn(t('qz.answers'), () => showAnswers(m)) : ''));
    } else if (doing && z.mode === 'chat') box.append(step(m, w));
    else if (z.closed) box.append(h('div', { class: 'cx-f' }, h('span', {}, t('qz.over'))));
    else box.append(h('button', { class: 'btn accent block qz-go', type: 'button', onclick: (e) => { e.stopPropagation(); start(m); } }, t(me?.st === 'doing' ? 'qz.resume' : 'qz.start')));
    return box;
  }
  function choices(w, q, i, after) {
    const list = h('div', { class: 'qz-opts' });
    const paint = () => [...list.children].forEach((el, j) => {
      const on = (w.ans[i] || []).includes(j);
      el.classList.toggle('my', on); el.setAttribute('aria-checked', String(on)); el.firstChild.innerHTML = on ? icon('check') : '';
    });
    list.append(...q.opts.map((o, k) => h('button', {
      class: 'qz-o', type: 'button', role: q.multi ? 'checkbox' : 'radio',
      onclick: (e) => {
        e.stopPropagation();
        const v = w.ans[i] || [];
        w.ans[i] = !q.multi ? [k] : v.includes(k) ? v.filter((x) => x !== k) : [...v, k].sort((x, y) => x - y);
        paint(); keep(w); after?.();
      },
    }, h('span', { class: `tick${q.multi ? ' sq' : ''}` }), h('span', { class: 'tx' }, o))));
    paint();
    return list;
  }
  /** Từng câu ngay trong chat */
  function step(m, w) {
    const q = w.qs[w.i], last = w.i === w.qs.length - 1;
    const go = (d) => { w.i += d; repaint(m); };
    const next = btn(t(last ? 'qz.submit' : 'qz.next'), () => (last ? submit(m) : go(1)), 'accent');
    const upd = () => { next.disabled = !last && !(w.ans[w.i] || []).length; }; upd();
    return h('div', { class: 'qz-step' }, h('div', { class: 'qz-bar' }, h('i', { style: `transform:scaleX(${(w.i + 1) / w.qs.length})` })),
      h('div', { class: 'qz-n' }, t('qz.qn', { n: `${w.i + 1}/${w.qs.length}` }), q.multi ? h('em', {}, t('qz.multi')) : ''), h('div', { class: 'qz-q' }, q.q),
      choices(w, q, w.i, upd), h('div', { class: 'cx-f' }, w.i ? btn(t('common.back'), () => go(-1)) : h('span', {}), next));
  }

  // ================= Làm bài =================
  function keep(w) {
    clearTimeout(w.saver);
    w.saver = setTimeout(() => ask('quiz-save', { id: w.id, ans: w.ans }).then((r) => { if (r.me?.st === 'done') setMine(w.id, r.me); }), 250);
  }
  async function start(m) {
    let w = run.get(m.id);
    if (w?.busy) return;
    openChatAt(m);
    if (!w || w.lang !== S.lang) {
      const old = w, lang = S.lang;
      w = old || { id: m.id }; w.busy = true; run.set(m.id, w);
      const r = await ask('quiz-open', { id: m.id }); w.busy = false;
      if (!r.qs) {
        if (!old) run.delete(m.id);
        if (r.me) setMine(m.id, r.me); else toast(t(r.error === 'closed' ? 'qz.over' : 'qz.fail'));
        return;
      }
      Object.assign(w, { qs: r.qs, lang, end: r.me.left == null ? 0 : Date.now() + r.me.left });
      if (!w.ans) {
        w.ans = r.qs.map((_, i) => r.ans?.[i] || []);
        const first = w.ans.findIndex((a) => !a.length); w.i = first < 0 ? r.qs.length - 1 : first; // làm tiếp từ câu còn trống
      }
      (S.quiz ||= {})[m.id] = r.me;
    }
    repaint(m);
    if (m.quiz.mode === 'form') openForm(m, w);
  }
  function openForm(m, w) {
    const top = form === m.id ? sheetBody().scrollTop : 0;
    const left = h('span', {});
    const upd = () => { left.textContent = `${w.ans.filter((a) => a.length).length}/${w.qs.length}`; }; upd();
    openSheet(c.displayText(m) ?? m.text,
      ...w.qs.map((q, i) => h('div', { class: 'qz-card' },
        h('div', { class: 'qz-n' }, t('qz.qn', { n: i + 1 }), h('em', {}, [t('qz.ptsN', { n: q.pts }), q.multi ? t('qz.multi') : ''].filter(Boolean).join(', '))),
        h('div', { class: 'qz-q' }, q.q), choices(w, q, i, upd))),
      h('div', { class: 'qz-foot' }, timer(m.id), left, h('button', { class: 'btn accent', type: 'button', onclick: () => submit(m) }, t('qz.submit'))));
    form = m.id; S.onSheetClose = () => { form = null; };
    sheetBody().scrollTop = top;
  }
  async function submit(m, auto) {
    const w = run.get(m.id); if (!w || w.sending) return;
    const miss = w.ans.filter((a) => !a.length).length;
    if (!auto && miss && !confirm(t('qz.left', { n: miss }))) return;
    w.sending = true; clearTimeout(w.saver);
    const r = await ask('quiz-save', { id: m.id, ans: w.ans, submit: true }); w.sending = false;
    if (r.me?.st === 'done') setMine(m.id, r.me); else if (!auto) toast(t('qz.fail'));
  }
  function setMine(id, me) {
    const m = S.msgs.get(id), was = S.quiz?.[id];
    (S.quiz ||= {})[id] = me;
    if (!m?.quiz) return;
    if (me.st === 'done') {
      clearTimeout(run.get(id)?.saver); run.delete(id);
      if (form === id) closeSheet();
      if (was?.st !== 'done') toast([me.late ? t('qz.timeUp') : '', t('qz.mineToast', { s: me.score, n: m.quiz.total }), m.quiz.pass ? t(me.score >= m.quiz.pass ? 'qz.passed' : 'qz.failed') : ''].filter(Boolean).join(' · '), { ms: 9000 });
    }
    repaint(m);
  }
  setInterval(() => {
    for (const [id, w] of run) {
      if (!w.end || !w.qs) continue;
      const left = w.end - Date.now();
      document.querySelectorAll(`[data-qt="${CSS.escape(id)}"]`).forEach((el) => { el.lastChild.textContent = clock(left); el.classList.toggle('hot', left < 10000); });
      if (left <= 0 && !w.auto) { w.auto = true; submit(S.msgs.get(id), true); }
    }
  }, 250);

  // ================= Kết quả =================
  const answerList = (qs, ans) => qs.map((q, i) => h('div', { class: 'qz-card' },
    h('div', { class: 'qz-n' }, t('qz.qn', { n: i + 1 }), q.rate ? h('em', {}, q.rate) : ''), h('div', { class: 'qz-q' }, q.q),
    h('div', { class: 'qz-opts' }, ...q.opts.map((o, k) => {
      const right = q.key.includes(k), my = ans?.[i]?.includes(k);
      return h('div', { class: `qz-o${right ? ' right' : my ? ' wrong' : ''}` }, h('span', { class: `tick${q.key.length > 1 ? ' sq' : ''}`, html: right ? icon('check') : my ? icon('x') : '' }), h('span', { class: 'tx' }, o), my ? h('em', {}, t('qz.yours')) : '');
    }))));
  async function showAnswers(m) {
    const r = await ask('quiz-review', { id: m.id });
    if (!r.qs) return toast(t('qz.fail'));
    openSheet(t('qz.answers'), ...answerList(r.qs, r.ans));
  }
  async function openBoard(m, refresh) {
    const r = await ask('quiz-review', { id: m.id });
    if (refresh && board?.m.id !== m.id) return; // vừa đóng bảng
    if (!r.rows) return toast(t('qz.fail'));
    const z = m.quiz, top = refresh ? sheetBody().scrollTop : 0;
    const list = r.rows.sort((a, b) => (b.st === 'done') - (a.st === 'done') || (b.score || 0) - (a.score || 0) || (a.used || 0) - (b.used || 0));
    openSheet(`${t('qz.results')}: ${c.displayText(m) ?? m.text}`,
      list.length ? h('div', { class: 'qz-rows' }, ...list.map((x) => h('div', { class: 'qz-row' }, avatar(x, 'sm'),
        h('span', { class: 'nm' }, x.name, h('small', {}, x.st === 'done' ? clock(x.used) : t('qz.doing'))),
        x.st === 'done' ? h('b', {}, `${x.score}/${z.total}`) : '', x.st === 'done' ? badge(z, x.score) : ''))) : h('p', { class: 'hint' }, t('qz.noRows')),
      h('h4', {}, t('qz.key')), ...answerList(r.qs.map((q) => ({ ...q, rate: r.done ? t('qz.rate', { n: `${q.ok}/${r.done}` }) : '' }))));
    board = { m }; S.onSheetClose = () => { board = null; };
    sheetBody().scrollTop = top;
  }

  // ================= Soạn =================
  function area(val, ph, on) {
    const e = h('textarea', { class: 'field', rows: '1', placeholder: ph, 'aria-label': ph }); e.value = val;
    const fit = () => { e.style.height = 'auto'; e.style.height = `${e.scrollHeight + 2}px`; };
    e.oninput = () => { on(e.value); fit(); }; setTimeout(fit);
    return e;
  }
  const line = (val, ph, on) => { const e = h('input', { class: 'field', placeholder: ph, 'aria-label': ph, maxlength: '200' }); e.value = val; e.oninput = () => on(e.value); return e; };
  const num = (v, on, max) => { const e = h('input', { class: 'field', type: 'number', min: '0', max: String(max), inputmode: 'numeric' }); e.value = v; e.oninput = () => on(e.value); return e; };
  function sw(label, val, on, hint) {
    const i = h('input', { type: 'checkbox', checked: val ? '' : null }); i.onchange = () => on(i.checked);
    return h('label', { class: 'switch cx-sw' }, i, h('span', {}), h('em', {}, label, hint ? h('small', {}, hint) : ''));
  }
  const del = (fn, ic = 'x') => h('button', { class: 'icon-btn sm', type: 'button', title: t('chat.delete'), html: icon(ic), onclick: fn });
  const add = (label, fn) => h('button', { class: 'btn sm cx-add', type: 'button', onclick: fn }, ico('plus'), label);
  const cid = () => Math.random().toString(36).slice(2, 14);
  let pd = null, qd = null; // bản nháp: lỡ đóng cửa sổ thì mở lại vẫn còn
  async function send(kind, d, data, b, err) {
    b.disabled = true;
    const r = await ask('card-new', { kind, data, cid: d.cid });
    b.disabled = false;
    if (!r.ok) { err.textContent = t('qz.fail'); return; }
    if (kind === 'poll') pd = null; else qd = null;
    closeSheet(); openChatAt({ id: r.id });
  }
  function newPoll(focus) {
    const d = (pd ||= { q: '', opts: ['', ''], multi: false, cid: cid() }), err = h('div', { class: 'err' });
    const go = h('button', { class: 'btn accent block', type: 'button' }, t('pl.new'));
    go.onclick = () => {
      if (!d.q.trim() || d.opts.filter((x) => x.trim()).length < 2) { err.textContent = t('pl.need'); return; }
      send('poll', d, { q: d.q, opts: d.opts, multi: d.multi }, go, err);
    };
    const more = () => { d.opts.push(''); newPoll(d.opts.length - 1); };
    const fields = d.opts.map((o, i) => line(o, t('pl.opt', { n: i + 1 }), (v) => { d.opts[i] = v; }));
    fields.forEach((f, i) => { f.onkeydown = (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (fields[i + 1]) fields[i + 1].focus(); else if (d.opts.length < 12) more(); }; });
    const q = area(d.q, t('pl.qPh'), (v) => { d.q = v; });
    openSheet(t('pl.new'), h('section', {}, h('label', { class: 'fl' }, t('pl.q')), q),
      h('section', {}, ...fields.map((f, i) => h('div', { class: 'cx-line' }, f, d.opts.length > 2 ? del(() => { d.opts.splice(i, 1); newPoll(); }) : '')), d.opts.length < 12 ? add(t('pl.addOpt'), more) : ''),
      sw(t('pl.multi'), d.multi, (v) => { d.multi = v; }), err, go);
    setTimeout(() => { if (typeof focus === 'number') fields[focus].focus(); else if (!d.q) q.focus(); });
  }
  const blankQ = () => ({ q: '', opts: ['', '', '', ''], key: [], pts: 1 });
  function newQuiz(jump) {
    const d = (qd ||= { title: '', mode: 'chat', time: '', unit: 60, pass: '', review: false, qs: [blankQ()], cid: cid() }), err = h('div', { class: 'err' });
    const top = jump ? sheetBody().scrollTop : 0;
    const total = () => d.qs.reduce((s, q) => s + (Number(q.pts) || 1), 0);
    const passHint = h('small', { class: 'hint' }), updPass = () => { passHint.textContent = t('qz.passHint', { n: total() }); }; updPass();
    const time = num(d.time, (v) => { d.time = v; }, 9999); time.placeholder = t('qz.noTime');
    const unit = h('select', { class: 'field' }, h('option', { value: '60' }, t('qz.min')), h('option', { value: '1' }, t('qz.sec'))); unit.value = String(d.unit); unit.onchange = () => { d.unit = Number(unit.value); };
    const seg = h('div', { class: 'cx-seg' }, ...['chat', 'form'].map((k) => h('button', { type: 'button', class: d.mode === k ? 'on' : '', 'aria-pressed': String(d.mode === k), onclick: () => { d.mode = k; newQuiz(true); } }, t(k === 'chat' ? 'qz.modeChat' : 'qz.modeForm'))));
    const cards = d.qs.map((q, i) => h('div', { class: 'qz-card edit' },
      h('div', { class: 'qz-n' }, t('qz.qn', { n: i + 1 }), h('label', { class: 'cx-pts' }, t('qz.pts'), num(q.pts, (v) => { q.pts = v; updPass(); }, 100)), d.qs.length > 1 ? del(() => { d.qs.splice(i, 1); newQuiz(true); }, 'trash') : ''),
      area(q.q, t('pl.q'), (v) => { q.q = v; }), h('small', { class: 'hint' }, t('qz.right')),
      ...q.opts.map((o, k) => h('div', { class: 'cx-line' },
        h('button', { class: `tick sq${q.key.includes(k) ? ' on' : ''}`, type: 'button', role: 'checkbox', 'aria-checked': String(q.key.includes(k)), 'aria-label': t('qz.right'), html: q.key.includes(k) ? icon('check') : '', onclick: () => { q.key = q.key.includes(k) ? q.key.filter((x) => x !== k) : [...q.key, k]; newQuiz(true); } }),
        line(o, t('pl.opt', { n: k + 1 }), (v) => { q.opts[k] = v; }),
        q.opts.length > 2 ? del(() => { q.opts.splice(k, 1); q.key = q.key.filter((x) => x !== k).map((x) => (x > k ? x - 1 : x)); newQuiz(true); }) : '')),
      q.opts.length < 8 ? add(t('pl.addOpt'), () => { q.opts.push(''); newQuiz(true); }) : ''));
    const go = h('button', { class: 'btn accent block', type: 'button' }, t('qz.publish'));
    go.onclick = () => {
      if (!d.title.trim()) { err.textContent = t('qz.needTitle'); return; }
      const bad = d.qs.findIndex((q) => !q.q.trim() || q.opts.filter((o) => o.trim()).length < 2 || !q.key.some((k) => q.opts[k]?.trim()));
      if (bad >= 0) { err.textContent = t('qz.needQ', { n: bad + 1 }); cards[bad].classList.add('bad'); return; }
      if ((Number(d.pass) || 0) > total()) { err.textContent = t('qz.passHint', { n: total() }); return; }
      send('quiz', d, { title: d.title, mode: d.mode, sec: (Number(d.time) || 0) * d.unit, pass: Number(d.pass) || 0, review: d.review, qs: d.qs.map((q) => ({ ...q, pts: Number(q.pts) || 1 })) }, go, err);
    };
    const title = line(d.title, t('qz.name'), (v) => { d.title = v; });
    openSheet(t('qz.new'), h('section', {}, h('label', { class: 'fl' }, t('qz.name')), title), h('section', {}, h('label', { class: 'fl' }, t('qz.mode')), seg),
      h('div', { class: 'cx-two' }, h('div', {}, h('label', { class: 'fl' }, t('qz.time')), h('div', { class: 'cx-line' }, time, unit)), h('div', {}, h('label', { class: 'fl' }, t('qz.pass')), num(d.pass, (v) => { d.pass = v; }, 9999), passHint)),
      sw(t('qz.review'), d.review, (v) => { d.review = v; }, t('qz.reviewHint')), ...cards,
      d.qs.length < 50 ? add(t('qz.addQ'), () => { d.qs.push(blankQ()); newQuiz('end'); }) : '', err, go);
    if (jump === 'end') cards.at(-1).scrollIntoView({ block: 'center' }); else sheetBody().scrollTop = top;
    if (!jump && !d.title) setTimeout(() => title.focus());
  }

  // ================= Sự kiện =================
  const msg = (id, k) => { const m = S.msgs.get(id); return m?.[k] ? m : null; };
  socket.on('poll', ({ id, uid, vote }) => { const m = msg(id, 'poll'); if (!m) return; if (vote) m.poll.votes[uid] = vote; else delete m.poll.votes[uid]; repaint(m); });
  socket.on('poll-tr', ({ id, lang, opts }) => { const m = msg(id, 'poll'); if (!m) return; (m.poll.tr ||= {})[lang] = opts; if (lang === S.lang) repaint(m); });
  socket.on('card-closed', ({ id }) => { const m = msg(id, 'poll') || msg(id, 'quiz'); if (m) { (m.poll || m.quiz).closed = true; repaint(m); } });
  socket.on('quiz-stat', ({ id, done }) => { const m = msg(id, 'quiz'); if (m) { m.quiz.done = done; if (isBoss(m)) repaint(m); } });
  socket.on('quiz-mine', ({ id, me }) => setMine(id, me));
  socket.on('quiz-row', ({ id, row }) => {
    const m = msg(id, 'quiz'); if (!m) return;
    if (board?.m.id === id) return openBoard(m, true);
    if (row.st === 'done') toast(t('qz.rowToast', { name: row.name, s: row.score, n: m.quiz.total }), { ms: 6000, actions: [[t('qz.results'), () => openBoard(m), 'accent']] });
  });
  return {
    render: (m) => (m.poll ? pollCard(m) : quizCard(m)), newPoll: () => newPoll(), newQuiz: () => newQuiz(),
    // thẻ mới: bài thi luôn báo kèm nút Bắt đầu; bình chọn chỉ báo khi đang không nhìn khung chat
    announce(m, hidden) {
      if (m.quiz) { if (!isBoss(m)) toast(t('qz.newToast', { name: m.name }), { ms: 12000, actions: [[t('qz.start'), () => start(m), 'accent']] }); } else if (hidden) toast(t('pl.newToast', { name: m.name }), { ms: 9000, actions: [[t('pl.vote'), () => openChatAt(m), 'accent']] });
    },
    // đổi ngôn ngữ giữa chừng: lấy lại câu hỏi bằng ngôn ngữ mới, bài làm và giờ giữ nguyên
    relang() {
      if (board) openBoard(board.m, true);
      for (const [id, w] of run) { const m = S.msgs.get(id); if (w.qs && w.lang !== S.lang && m?.quiz && (m.quiz.mode === 'chat' || form === id)) start(m); }
    },
  };
};
