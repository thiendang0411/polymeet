(() => {
  'use strict';
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) return location.replace('/app');
  const root = document.documentElement, store = (() => { try { return localStorage; } catch { return { getItem() { return null; }, setItem() {} }; } })();
  const remember = (l) => { store.setItem('pm_lang', l); store.setItem('pm_lang_src', 'manual'); document.cookie = `pm_lang=${l};path=/;max-age=31536000;samesite=lax`; };
  // đã tự chọn ngôn ngữ trong ứng dụng từ trước thì trang này theo lựa chọn đó
  const mine = store.getItem('pm_lang'), asked = new URLSearchParams(location.search).get('lang');
  if (mine && !asked && store.getItem('pm_lang_src') !== 'auto' && mine !== root.dataset.want && !/(^|;\s*)pm_lang=/.test(document.cookie)) { remember(mine); return location.reload(); }
  document.querySelectorAll('[data-lang]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); remember(a.dataset.lang); location.href = '/'; }));

  // ---------- cài ứng dụng ----------
  const UA = navigator.userAgent, os = /iPad|iPhone|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(UA) ? 'android' : 'pc';
  const mineDev = document.querySelector(`.devices [data-os=${os}]`); mineDev.classList.add('mine'); mineDev.parentElement.prepend(mineDev); // máy đang dùng đứng đầu
  let ask = null; const now = document.getElementById('installNow');
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; now.hidden = false; });
  addEventListener('appinstalled', () => { now.hidden = true; });
  now.onclick = async () => { if (!ask) return; const a = ask; ask = null; a.prompt(); await a.userChoice.catch(() => {}); now.hidden = true; };
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  const menu = document.querySelector('.langs-menu');
  addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });

  window.pmFilm = PMFilm.mount(document.querySelector('.film'), JSON.parse(document.getElementById('filmText').textContent));

  // ---------- cùng một cuộc trò chuyện, ba màn hình ----------
  const WHO = [{ n: 'An', i: 'A', l: 'vi', lang: 'Tiếng Việt' }, { n: '由紀', i: '由', l: 'ja', lang: '日本語' }, { n: 'Emma', i: 'E', l: 'en', lang: 'English' }];
  const TALK = [
    [0, { vi: 'Chào mọi người, lô hàng tháng này dự kiến giao ngày 20.', ja: '皆さん、こんにちは。今月分の貨物は20日に納品の予定です。', en: 'Hello everyone, this month’s shipment is due on the 20th.' }],
    [1, { ja: 'ありがとうございます。検品に三日ほど必要です。', vi: 'Cảm ơn bạn. Chúng tôi cần khoảng ba ngày để kiểm hàng.', en: 'Thank you. We need about three days for inspection.' }],
    [2, { en: 'Then let’s sign the acceptance on the 23rd.', vi: 'Vậy chúng ta ký nghiệm thu vào ngày 23 nhé.', ja: 'では、23日に検収の署名をしましょう。' }],
  ];
  const el = (tag, cls, txt, lang) => { const x = document.createElement(tag); if (cls) x.className = cls; if (txt) x.textContent = txt; if (lang) x.lang = lang; return x; };
  const box = document.querySelector('.seats'), tabs = document.querySelector('.seat-tabs');
  const first = Math.max(0, WHO.findIndex((w) => w.l === root.lang));
  const pick = (k) => { [...box.children].forEach((s, i) => s.classList.toggle('on', i === k)); [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', i === k)); };
  WHO.forEach((w, k) => {
    const s = el('article', 'seat'); s.dir = 'ltr';
    const hd = el('header'); hd.append(el('span', `av p${k}`, w.i), el('b', '', w.n, w.l), el('span', 'sl', w.lang, w.l)); s.append(hd);
    for (const [from, m] of TALK) {
      const own = from === k, b = el('div', own ? 'msg own' : 'msg');
      if (!own) b.append(el('small', '', WHO[from].n));
      b.append(el('p', '', m[w.l], w.l));
      if (!own) b.append(el('p', 'src', m[WHO[from].l], WHO[from].l));
      s.append(b);
    }
    box.append(s);
    const b = el('button', '', w.lang, w.l); b.type = 'button'; b.onclick = () => pick(k); tabs.append(b);
  });
  pick(first);
})();
