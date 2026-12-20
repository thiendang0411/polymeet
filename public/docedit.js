// PolyMeet: sửa chung file Excel (.xlsx, .csv) và Word (.docx) ngay trong phòng họp.
// Mọi người cùng sửa, thấy ô/đoạn người khác đang đứng; lưu thành bản mới hoặc tải xuống.
(() => {
  'use strict';
  let D = null; // phiên đang mở

  const isOffice = (f) => !!f && /\.(xlsx|csv|docx)$/i.test(f.name || '');
  const isSheet = (f) => /\.(xlsx|csv)$/i.test(f?.name || '');

  // ================= Công thức =================
  const colName = (c) => { let s = ''; c += 1; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
  const colNum = (s) => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const ERR = (code) => ({ err: code });
  const isErr = (v) => v && typeof v === 'object' && 'err' in v;

  function tokenize(src) {
    src = String(src).replace(/_xl(?:fn|ws|udf)\./gi, ''); // Excel lưu hàm mới kèm tiền tố _xlfn.
    const out = []; let i = 0;
    const re = {
      ws: /^\s+/, num: /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/, str: /^"((?:[^"]|"")*)"/,
      ref: /^(?:(?:'((?:[^']|'')+)'|([A-Za-z_À-ỹ][\wÀ-ỹ.]*))!)?\$?([A-Za-z]{1,3})\$?(\d{1,6})(?::\$?([A-Za-z]{1,3})\$?(\d{1,6}))?(?![\w(])/,
      col: /^(?:(?:'((?:[^']|'')+)'|([A-Za-z_À-ỹ][\wÀ-ỹ.]*))!)?\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![\w(])/,
      fn: /^([A-Za-z][A-Za-z0-9._]*)\s*\(/, bool: /^(TRUE|FALSE)(?![\w(])/i,
      name: /^([A-Za-z_\\À-ỹ][\wÀ-ỹ.]*)(?![\w(!])/,
      op: /^(<=|>=|<>|[-+*/^&=<>%(),:;])/,
    };
    while (i < src.length) {
      const s = src.slice(i); let m;
      if ((m = re.ws.exec(s))) { i += m[0].length; continue; }
      if ((m = re.str.exec(s))) { out.push({ t: 'str', v: m[1].replace(/""/g, '"') }); i += m[0].length; continue; }
      if ((m = re.num.exec(s))) { out.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue; }
      if ((m = re.bool.exec(s))) { out.push({ t: 'bool', v: m[1].toUpperCase() === 'TRUE' }); i += m[0].length; continue; }
      if ((m = re.ref.exec(s))) {
        const sheet = m[1] ? m[1].replace(/''/g, "'") : m[2] || null;
        const a = { r: Number(m[4]) - 1, c: colNum(m[3]) };
        const b = m[5] ? { r: Number(m[6]) - 1, c: colNum(m[5]) } : null;
        out.push({ t: 'ref', sheet, a, b }); i += m[0].length; continue;
      }
      if ((m = re.col.exec(s))) {
        const sheet = m[1] ? m[1].replace(/''/g, "'") : m[2] || null;
        out.push({ t: 'ref', sheet, a: { r: 0, c: colNum(m[3]) }, b: { r: 1e6, c: colNum(m[4]) }, whole: true }); i += m[0].length; continue;
      }
      if ((m = re.fn.exec(s))) { out.push({ t: 'fn', v: m[1].toUpperCase() }); i += m[0].length; continue; }
      if ((m = re.name.exec(s))) { out.push({ t: 'name', v: m[1].toUpperCase() }); i += m[0].length; continue; }
      if ((m = re.op.exec(s))) { out.push({ t: 'op', v: m[1] === ';' ? ',' : m[1] }); i += m[0].length; continue; }
      throw new Error('#NAME?');
    }
    return out;
  }
  function parseFormula(src) {
    const tk = tokenize(src); let p = 0;
    const peek = () => tk[p]; const isOp = (v) => tk[p]?.t === 'op' && tk[p].v === v;
    const expect = (v) => { if (!isOp(v)) throw new Error('#ERROR!'); p++; };
    const cmp = () => { let l = cat(); while (['=', '<>', '<', '>', '<=', '>='].some(isOp)) { const o = tk[p++].v; l = { op: o, l, r: cat() }; } return l; };
    const cat = () => { let l = add(); while (isOp('&')) { p++; l = { op: '&', l, r: add() }; } return l; };
    const add = () => { let l = mul(); while (isOp('+') || isOp('-')) { const o = tk[p++].v; l = { op: o, l, r: mul() }; } return l; };
    const mul = () => { let l = pow(); while (isOp('*') || isOp('/')) { const o = tk[p++].v; l = { op: o, l, r: pow() }; } return l; };
    const pow = () => { let l = una(); while (isOp('^')) { p++; l = { op: '^', l, r: una() }; } return l; };
    const una = () => { if (isOp('-')) { p++; return { op: 'neg', l: una() }; } if (isOp('+')) { p++; return una(); } return pct(); };
    const pct = () => { let e = prim(); while (isOp('%')) { p++; e = { op: '%', l: e }; } return e; };
    const prim = () => {
      const x = peek(); if (!x) throw new Error('#ERROR!');
      if (x.t === 'num' || x.t === 'str' || x.t === 'bool') { p++; return { k: x.v }; }
      if (x.t === 'ref') { p++; return { ref: x }; }
      if (x.t === 'name') { p++; return { name: x.v }; }
      if (x.t === 'fn') {
        p++; const args = [];
        if (!isOp(')')) { args.push(cmp()); while (isOp(',')) { p++; args.push(cmp()); } }
        expect(')'); return { fn: x.v, args };
      }
      if (isOp('(')) { p++; const e = cmp(); expect(')'); return e; }
      throw new Error('#ERROR!');
    };
    const e = cmp(); if (p < tk.length) throw new Error('#ERROR!');
    return e;
  }
  const num = (v) => {
    if (isErr(v)) throw v;
    if (v === '' || v == null) return 0;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return v;
    const n = Number(String(v).replace(/,/g, '').trim());
    if (String(v).trim() !== '' && !Number.isNaN(n)) return n;
    throw ERR('#VALUE!');
  };
  const str = (v) => { if (isErr(v)) throw v; if (v == null) return ''; if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'; return String(v); };
  const flat = (args) => args.flatMap((a) => (a && a.range ? a.range.flat() : [a]));
  const numsOf = (args) => {
    const out = [];
    for (const a of args) {
      if (a && a.range) { for (const v of a.range.flat()) { if (isErr(v)) throw v; if (typeof v === 'number') out.push(v); } } else out.push(num(a));
    }
    return out;
  };
  const crit = (c) => {
    const s = str(c); const m = /^(<=|>=|<>|=|<|>)?(.*)$/.exec(s); const op = m[1] || '='; const rhs = m[2];
    const n = Number(rhs); const isN = rhs.trim() !== '' && !Number.isNaN(n);
    const re = !isN && /[*?]/.test(rhs) ? new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
    return (v) => {
      if (isN && v !== '' && v != null && !Number.isNaN(Number(v))) { const x = Number(v); return { '=': x === n, '<>': x !== n, '<': x < n, '>': x > n, '<=': x <= n, '>=': x >= n }[op]; }
      const a = str(v).toLowerCase(), b = rhs.toLowerCase();
      if (re) return op === '<>' ? !re.test(str(v)) : re.test(str(v));
      return { '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[op];
    };
  };
  const roundTo = (x, d, mode) => { const f = 10 ** d; const v = x * f; const r = mode === 'up' ? Math.sign(v) * Math.ceil(Math.abs(v) - 1e-9) : mode === 'down' ? Math.sign(v) * Math.floor(Math.abs(v) + 1e-9) : Math.sign(v) * Math.round(Math.abs(v) + 1e-9); return r / f; };
  const arr = (a) => (a && a.range ? a.range.flat() : [a]);
  const multiCrit = (a, from) => { // các cặp (vùng, điều kiện) của SUMIFS/COUNTIFS...
    const pairs = []; for (let i = from; i + 1 < a.length; i += 2) pairs.push([arr(a[i]), crit(a[i + 1])]);
    const n = pairs[0]?.[0].length || 0;
    return Array.from({ length: n }, (_, i) => pairs.every(([rg, t]) => t(rg[i])));
  };
  const fmtNum = (v, f) => {
    if (typeof v !== 'number' || !f) return null;
    const secs = String(f).split(';');
    if (v === 0 && secs.length >= 3) { const z = secs[2]; if (!/[0#?]/.test(z)) return z.replace(/[_*]./g, '').replace(/\\(.)/g, '$1').replace(/"/g, '').trim(); }
    const sec = secs[v < 0 && secs.length > 1 ? 1 : 0] || String(f);
    const clean = (x) => x.replace(/\[[^\]]*\]/g, '').replace(/[_*]./g, '').replace(/\\(.)/g, '$1').replace(/"([^"]*)"/g, '$1');
    const first = sec.search(/[0#?]/), last = Math.max(sec.lastIndexOf('0'), sec.lastIndexOf('#'), sec.lastIndexOf('?'));
    const pre = first < 0 ? '' : clean(sec.slice(0, first));
    const suf = last < 0 ? '' : clean(sec.slice(last + 1).replace(/%/g, '').replace(/^[.,]+/, ''));
    const pct = sec.includes('%');
    const dec = (sec.match(/\.([0#?]+)/)?.[1] || '').replace(/[#?]/g, '').length;
    const grp = /[#0],[#0]/.test(sec);
    let x = Math.abs(pct ? v * 100 : v);
    const body = x.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: grp });
    const neg = v < 0 && secs.length < 2 ? '-' : '';
    return `${neg}${pre}${body}${pct ? '%' : ''}${suf}`.trim();
  };
  const dateParts = (v) => { const d = new Date(typeof v === 'number' ? Math.round((v - 25569) * 864e5) : String(v)); if (Number.isNaN(+d)) throw ERR('#VALUE!'); return d; };
  const FN = {
    SUM: (a) => numsOf(a).reduce((s, x) => s + x, 0),
    PRODUCT: (a) => numsOf(a).reduce((s, x) => s * x, 1),
    AVERAGE: (a) => { const n = numsOf(a); if (!n.length) throw ERR('#DIV/0!'); return n.reduce((s, x) => s + x, 0) / n.length; },
    MIN: (a) => { const n = numsOf(a); return n.length ? Math.min(...n) : 0; },
    MAX: (a) => { const n = numsOf(a); return n.length ? Math.max(...n) : 0; },
    COUNT: (a) => flat(a).filter((v) => typeof v === 'number').length,
    COUNTA: (a) => flat(a).filter((v) => v !== '' && v != null).length,
    COUNTBLANK: (a) => flat(a).filter((v) => v === '' || v == null).length,
    IF: (a) => (num(a[0]) ? a[1] ?? true : a[2] ?? false),
    IFERROR: (a) => (isErr(a[0]) ? a[1] : a[0]),
    AND: (a) => flat(a).every((v) => num(v)), OR: (a) => flat(a).some((v) => num(v)), NOT: (a) => !num(a[0]),
    ROUND: (a) => roundTo(num(a[0]), num(a[1] ?? 0)), ROUNDUP: (a) => roundTo(num(a[0]), num(a[1] ?? 0), 'up'), ROUNDDOWN: (a) => roundTo(num(a[0]), num(a[1] ?? 0), 'down'),
    INT: (a) => Math.floor(num(a[0])), ABS: (a) => Math.abs(num(a[0])), SQRT: (a) => { const x = num(a[0]); if (x < 0) throw ERR('#NUM!'); return Math.sqrt(x); },
    POWER: (a) => num(a[0]) ** num(a[1]), MOD: (a) => { const d = num(a[1]); if (!d) throw ERR('#DIV/0!'); const x = num(a[0]); return x - d * Math.floor(x / d); },
    CONCAT: (a) => flat(a).map(str).join(''), CONCATENATE: (a) => flat(a).map(str).join(''),
    TEXTJOIN: (a) => flat(a.slice(2)).map(str).filter((x) => !num(a[1]) || x !== '').join(str(a[0])),
    LEN: (a) => str(a[0]).length, UPPER: (a) => str(a[0]).toUpperCase(), LOWER: (a) => str(a[0]).toLowerCase(), TRIM: (a) => str(a[0]).trim().replace(/\s+/g, ' '),
    LEFT: (a) => str(a[0]).slice(0, a[1] == null ? 1 : num(a[1])), RIGHT: (a) => { const s = str(a[0]); const n = a[1] == null ? 1 : num(a[1]); return n ? s.slice(-n) : ''; },
    MID: (a) => str(a[0]).substr(num(a[1]) - 1, num(a[2])),
    TODAY: () => new Date().toISOString().slice(0, 10), NOW: () => new Date().toLocaleString(),
    SUMIF: (a) => { const t = crit(a[1]); const rg = a[0].range.flat(); const sr = (a[2] || a[0]).range.flat(); return rg.reduce((s, v, i) => s + (t(v) && typeof sr[i] === 'number' ? sr[i] : 0), 0); },
    COUNTIF: (a) => { const t = crit(a[1]); return a[0].range.flat().filter((v) => t(v)).length; },
    AVERAGEIF: (a) => { const t = crit(a[1]); const rg = a[0].range.flat(); const sr = (a[2] || a[0]).range.flat(); const v = rg.map((x, i) => (t(x) && typeof sr[i] === 'number' ? sr[i] : null)).filter((x) => x != null); if (!v.length) throw ERR('#DIV/0!'); return v.reduce((s, x) => s + x, 0) / v.length; },
    SUMPRODUCT: (a) => {
      const ls = a.map(arr); const n = ls[0].length; if (ls.some((l) => l.length !== n)) throw ERR('#VALUE!');
      let t = 0; for (let i = 0; i < n; i++) { let p = 1; for (const l of ls) { const v = l[i]; if (isErr(v)) throw v; p *= typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0; } t += p; } return t;
    },
    SUMIFS: (a) => { const ok = multiCrit(a, 1), sr = arr(a[0]); return ok.reduce((s, y, i) => s + (y && typeof sr[i] === 'number' ? sr[i] : 0), 0); },
    COUNTIFS: (a) => multiCrit(a, 0).filter(Boolean).length,
    AVERAGEIFS: (a) => { const ok = multiCrit(a, 1), sr = arr(a[0]); const v = sr.filter((x, i) => ok[i] && typeof x === 'number'); if (!v.length) throw ERR('#DIV/0!'); return v.reduce((s, x) => s + x, 0) / v.length; },
    MAXIFS: (a) => { const ok = multiCrit(a, 1), sr = arr(a[0]); const v = sr.filter((x, i) => ok[i] && typeof x === 'number'); return v.length ? Math.max(...v) : 0; },
    MINIFS: (a) => { const ok = multiCrit(a, 1), sr = arr(a[0]); const v = sr.filter((x, i) => ok[i] && typeof x === 'number'); return v.length ? Math.min(...v) : 0; },
    INDEX: (a) => {
      const tb = a[0]?.range; if (!tb) return a[0];
      let r = a[1] == null ? 1 : num(a[1]), c = a[2] == null ? 1 : num(a[2]);
      if (tb.length === 1 && a[2] == null) { c = r; r = 1; }
      if (r < 1 || c < 1 || r > tb.length || c > (tb[0]?.length || 0)) throw ERR('#REF!');
      return tb[r - 1][c - 1];
    },
    MATCH: (a) => {
      const l = arr(a[1]), type = a[2] == null ? 1 : num(a[2]), key = a[0];
      if (type === 0) { const t = typeof key === 'string' && /[*?]/.test(key) ? crit(key) : (v) => (typeof key === 'number' ? v === key : str(v).toLowerCase() === str(key).toLowerCase()); const i = l.findIndex((v) => t(v)); if (i < 0) throw ERR('#N/A'); return i + 1; }
      let best = -1; for (let i = 0; i < l.length; i++) { const v = l[i]; if (v === '' || v == null) continue; if (type > 0 ? v <= key : v >= key) best = i; else break; }
      if (best < 0) throw ERR('#N/A'); return best + 1;
    },
    XLOOKUP: (a) => {
      const l = arr(a[1]), rv = a[2]?.range; const i = l.findIndex((v) => (typeof a[0] === 'number' ? v === a[0] : str(v).toLowerCase() === str(a[0]).toLowerCase()));
      if (i < 0) { if (a[3] != null) return a[3]; throw ERR('#N/A'); }
      if (!rv) return a[2];
      return rv.length === l.length ? rv[i][0] : rv[0][i];
    },
    HLOOKUP: (a) => {
      const tb = a[1]?.range; if (!tb) throw ERR('#VALUE!'); const ri = num(a[2]) - 1; const exact = a[3] != null && !num(a[3]);
      if (ri < 0 || ri >= tb.length) throw ERR('#REF!');
      const top = tb[0]; let j = -1;
      if (exact) j = top.findIndex((v) => str(v).toLowerCase() === str(a[0]).toLowerCase());
      else top.forEach((v, k) => { if (typeof v === 'number' && v <= num(a[0])) j = k; });
      if (j < 0) throw ERR('#N/A'); return tb[ri][j];
    },
    LOOKUP: (a) => { // tìm gần đúng: giá trị lớn nhất <= khóa trong vùng đã sắp xếp
      const l = arr(a[1]), rv = a[2] ? arr(a[2]) : l, key = a[0];
      let j = -1; for (let i = 0; i < l.length; i++) { const v = l[i]; if (v === '' || v == null) continue; if (typeof key === 'number' ? typeof v === 'number' && v <= key : str(v).toLowerCase() <= str(key).toLowerCase()) j = i; }
      if (j < 0) throw ERR('#N/A'); return rv[j];
    },
    CHOOSE: (a) => { const i = num(a[0]); if (i < 1 || i >= a.length) throw ERR('#VALUE!'); return a[i]; },
    SWITCH: (a) => { for (let i = 1; i + 1 < a.length; i += 2) if (str(a[i]).toLowerCase() === str(a[0]).toLowerCase()) return a[i + 1]; if (a.length % 2 === 0) return a[a.length - 1]; throw ERR('#N/A'); },
    SUBTOTAL: (a) => { const k = num(a[0]) % 100; const fn = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 9: 'SUM' }[k]; if (!fn) throw ERR('#VALUE!'); return FN[fn](a.slice(1)); },
    MEDIAN: (a) => { const n = numsOf(a).sort((x, y) => x - y); if (!n.length) throw ERR('#NUM!'); const h = n.length >> 1; return n.length % 2 ? n[h] : (n[h - 1] + n[h]) / 2; },
    LARGE: (a) => { const n = numsOf([a[0]]).sort((x, y) => y - x); const k = num(a[1]); if (k < 1 || k > n.length) throw ERR('#NUM!'); return n[k - 1]; },
    SMALL: (a) => { const n = numsOf([a[0]]).sort((x, y) => x - y); const k = num(a[1]); if (k < 1 || k > n.length) throw ERR('#NUM!'); return n[k - 1]; },
    RANK: (a) => { const n = numsOf([a[1]]); const x = num(a[0]); const asc = a[2] != null && num(a[2]); if (!n.includes(x)) throw ERR('#N/A'); return n.filter((y) => (asc ? y < x : y > x)).length + 1; },
    CEILING: (a) => { const x = num(a[0]), s = a[1] == null ? 1 : num(a[1]); return s ? Math.ceil(x / s - 1e-9) * s : 0; },
    FLOOR: (a) => { const x = num(a[0]), s = a[1] == null ? 1 : num(a[1]); return s ? Math.floor(x / s + 1e-9) * s : 0; },
    MROUND: (a) => { const x = num(a[0]), s = num(a[1]); return s ? Math.round(x / s) * s : 0; },
    TRUNC: (a) => roundTo(num(a[0]), num(a[1] ?? 0), 'down'), SIGN: (a) => Math.sign(num(a[0])), PI: () => Math.PI,
    EXP: (a) => Math.exp(num(a[0])), LN: (a) => Math.log(num(a[0])), LOG10: (a) => Math.log10(num(a[0])), LOG: (a) => Math.log(num(a[0])) / Math.log(a[1] == null ? 10 : num(a[1])),
    VALUE: (a) => num(a[0]), N: (a) => (typeof a[0] === 'number' ? a[0] : typeof a[0] === 'boolean' ? +a[0] : 0),
    ISBLANK: (a) => a[0] === '' || a[0] == null, ISNUMBER: (a) => typeof a[0] === 'number', ISTEXT: (a) => typeof a[0] === 'string' && a[0] !== '',
    TEXT: (a) => fmtNum(num(a[0]), str(a[1])) ?? str(a[0]),
    SUBSTITUTE: (a) => { const s0 = str(a[0]), f = str(a[1]), r = str(a[2]); if (!f) return s0; if (a[3] == null) return s0.split(f).join(r); let k = num(a[3]), i = -1; while (k-- > 0) { i = s0.indexOf(f, i + 1); if (i < 0) return s0; } return s0.slice(0, i) + r + s0.slice(i + f.length); },
    FIND: (a) => { const i = str(a[1]).indexOf(str(a[0]), (a[2] == null ? 1 : num(a[2])) - 1); if (i < 0) throw ERR('#VALUE!'); return i + 1; },
    SEARCH: (a) => { const i = str(a[1]).toLowerCase().indexOf(str(a[0]).toLowerCase(), (a[2] == null ? 1 : num(a[2])) - 1); if (i < 0) throw ERR('#VALUE!'); return i + 1; },
    PROPER: (a) => str(a[0]).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (x, b, c) => b + c.toUpperCase()),
    REPT: (a) => str(a[0]).repeat(Math.max(0, Math.min(1000, num(a[1])))), EXACT: (a) => str(a[0]) === str(a[1]),
    YEAR: (a) => dateParts(a[0]).getFullYear(), MONTH: (a) => dateParts(a[0]).getMonth() + 1, DAY: (a) => dateParts(a[0]).getDate(),
    DATE: (a) => new Date(Date.UTC(num(a[0]), num(a[1]) - 1, num(a[2]))).toISOString().slice(0, 10),
    ROWS: (a) => (a[0]?.range ? a[0].range.length : 1), COLUMNS: (a) => (a[0]?.range ? a[0].range[0].length : 1),
    'CEILING.MATH': (a) => FN.CEILING(a), 'FLOOR.MATH': (a) => FN.FLOOR(a), 'RANK.EQ': (a) => FN.RANK(a),
    VLOOKUP: (a) => {
      const key = a[0]; const tb = a[1]?.range; if (!tb) throw ERR('#VALUE!'); const ci = num(a[2]) - 1; const approx = a[3] == null ? true : !!num(a[3]);
      if (ci < 0 || ci >= (tb[0]?.length || 0)) throw ERR('#REF!');
      if (!approx) { const row = tb.find((r) => str(r[0]).toLowerCase() === str(key).toLowerCase()); if (!row) throw ERR('#N/A'); return row[ci]; }
      let best = null; for (const r of tb) { if (typeof r[0] === 'number' && r[0] <= num(key)) best = r; } if (!best) throw ERR('#N/A'); return best[ci];
    },
  };

  function makeCalc(sheets, names = {}) {
    const nameRefs = new Map();
    const nameRef = (n) => {
      if (nameRefs.has(n)) return nameRefs.get(n);
      let r = null;
      try { const tk = tokenize(String(names[n] || '').replace(/^=/, '')); if (tk.length === 1 && tk[0].t === 'ref') r = tk[0]; } catch { /* tên trỏ tới công thức phức tạp */ }
      nameRefs.set(n, r); return r;
    };
    const cache = new Map(); const busy = new Set(); const parsed = new Map();
    const sheetIdx = (name, cur) => { if (!name) return cur; const i = sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()); if (i < 0) throw ERR('#REF!'); return i; };
    const value = (si, r, c) => {
      const key = `${si}:${r},${c}`;
      if (cache.has(key)) return cache.get(key);
      const raw = sheets[si]?.cells[`${r},${c}`];
      let v;
      if (raw == null || raw === '') v = '';
      else if (typeof raw === 'number') v = raw;
      else if (typeof raw === 'boolean') v = raw;
      else if (String(raw).startsWith('=') && String(raw).length > 1) {
        if (busy.has(key)) return ERR('#CYCLE!');
        busy.add(key);
        try {
          let ast = parsed.get(raw);
          if (!ast) { ast = parseFormula(String(raw).slice(1)); parsed.set(raw, ast); }
          v = ev(ast, si);
          if (v && v.range) v = v.range[0]?.[0] ?? '';
        } catch (e) { v = isErr(e) ? e : ERR(/^#/.test(e.message) ? e.message : '#ERROR!'); }
        busy.delete(key);
        // hàm/cú pháp chưa hỗ trợ: dùng kết quả Excel đã tính sẵn trong file (khi ô chưa bị sửa)
        const saved = sheets[si]?.cache?.[`${r},${c}`];
        if (isErr(v) && ['#NAME?', '#ERROR!'].includes(v.err) && saved && saved[0] === raw) v = saved[1];
      } else {
        const s = String(raw); const n = Number(s);
        v = s.trim() !== '' && !Number.isNaN(n) && /^\s*-?[\d.]+(e[+-]?\d+)?\s*$/i.test(s) ? n : /^(true|false)$/i.test(s) ? /^true$/i.test(s) : s;
      }
      if (typeof v === 'number' && !Number.isFinite(v)) v = ERR('#NUM!');
      cache.set(key, v);
      return v;
    };
    function ev(n, si) {
      if ('k' in n) return n.k;
      if (n.name) { const r = nameRef(n.name); if (!r) throw ERR('#NAME?'); return ev({ ref: r }, si); }
      if (n.ref) {
        const s = sheetIdx(n.ref.sheet, si);
        let { a, b } = n.ref;
        if (n.ref.whole) b = { r: Math.max(0, (sheets[s]?.rows || 1) - 1), c: b.c };
        if (!b) return value(s, a.r, a.c);
        const r0 = Math.min(a.r, b.r), r1 = Math.min(Math.max(a.r, b.r), r0 + 5000), c0 = Math.min(a.c, b.c), c1 = Math.min(Math.max(a.c, b.c), c0 + 200);
        const range = [];
        for (let r = r0; r <= r1; r++) { const row = []; for (let c = c0; c <= c1; c++) row.push(value(s, r, c)); range.push(row); }
        return { range };
      }
      if (n.fn) {
        const f = FN[n.fn] || (['IFNA', 'ISERROR', 'ISNA', 'ISERR', 'IFS'].includes(n.fn) ? true : null); if (!f) throw ERR('#NAME?');
        if (n.fn === 'IF') { const c = ev(n.args[0], si); if (isErr(c)) throw c; return num(c && c.range ? c.range[0][0] : c) ? (n.args[1] ? ev(n.args[1], si) : true) : (n.args[2] ? ev(n.args[2], si) : false); }
        const tryEv = (x) => { try { const v = ev(x, si); return v && v.range ? v.range[0]?.[0] ?? '' : v; } catch (e) { return isErr(e) ? e : ERR('#ERROR!'); } };
        if (n.fn === 'IFNA') { const v = tryEv(n.args[0]); return isErr(v) && v.err === '#N/A' ? ev(n.args[1], si) : v; }
        if (n.fn === 'ISERROR') return isErr(tryEv(n.args[0]));
        if (n.fn === 'ISNA') { const v = tryEv(n.args[0]); return isErr(v) && v.err === '#N/A'; }
        if (n.fn === 'ISERR') { const v = tryEv(n.args[0]); return isErr(v) && v.err !== '#N/A'; }
        if (n.fn === 'IFS') { for (let i = 0; i + 1 < n.args.length; i += 2) { const c = ev(n.args[i], si); if (num(c && c.range ? c.range[0][0] : c)) return ev(n.args[i + 1], si); } throw ERR('#N/A'); }
        if (n.fn === 'IFERROR') { let v; try { v = ev(n.args[0], si); if (v && v.range) v = v.range[0][0]; } catch (e) { v = isErr(e) ? e : ERR('#ERROR!'); } return isErr(v) ? ev(n.args[1], si) : v; }
        return f(n.args.map((x) => ev(x, si)));
      }
      const L = () => { const v = ev(n.l, si); return v && v.range ? v.range[0]?.[0] ?? '' : v; };
      const R = () => { const v = ev(n.r, si); return v && v.range ? v.range[0]?.[0] ?? '' : v; };
      switch (n.op) {
        case 'neg': return -num(L());
        case '%': return num(L()) / 100;
        case '+': return num(L()) + num(R());
        case '-': return num(L()) - num(R());
        case '*': return num(L()) * num(R());
        case '/': { const d = num(R()); if (!d) throw ERR('#DIV/0!'); return num(L()) / d; }
        case '^': return num(L()) ** num(R());
        case '&': return str(L()) + str(R());
        default: {
          const a = L(), b = R(); if (isErr(a)) throw a; if (isErr(b)) throw b;
          const both = typeof a === 'number' && typeof b === 'number';
          const x = both ? a : str(a).toLowerCase(), y = both ? b : str(b).toLowerCase();
          return { '=': x === y, '<>': x !== y, '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[n.op];
        }
      }
    }
    return { value, reset: () => { cache.clear(); } };
  }
  const show = (v, f) => {
    if (isErr(v)) return v.err;
    if (f) { const x = fmtNum(v, f); if (x != null) return x; }
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') {
      if (Number.isInteger(v)) return Math.abs(v) >= 1e4 ? v.toLocaleString('en-US') : String(v);
      const r = Number(v.toPrecision(12));
      return Math.abs(r) >= 1e4 ? r.toLocaleString('en-US', { maximumFractionDigits: 10 }) : String(r);
    }
    return v == null ? '' : String(v);
  };

  // ================= Khung chung =================
  function open(ctx, m) {
    if (D && D.m.id === m.id && D.mini) return D.setMini(false);
    if (D) close();
    const { t, h, icon, socket, toast } = ctx;
    const root = document.getElementById('docedit');
    D = { ctx, m, root, off: [] };
    const sess = D;
    const chatOn = () => (localStorage.getItem('pm.wb-chat') ?? (innerWidth < 1000 ? '0' : '1')) !== '0'; // iPad dọc: mặc định ẩn để đủ chỗ
    const viewersEl = h('div', { class: 'an-viewers' });
    const status = h('small', { class: 'de-status' }, t('de.loading'));
    const chatBtn = h('button', { class: `btn sm hide-xs${chatOn() ? ' on' : ''}`, title: t('ann.chatHint'), onclick: () => setChat(!document.body.classList.contains('wb-chat')) }, h('span', { html: icon('chat') }), h('span', { class: 'lbl' }, t('ann.chat')));
    const setChat = (on) => { document.body.classList.toggle('wb-chat', on); chatBtn.classList.toggle('on', on); localStorage.setItem('pm.wb-chat', on ? '1' : '0'); };
    const saveBtn = h('button', { class: 'btn sm accent hidden', title: t('de.postHint'), onclick: () => save(true) }, h('span', { html: icon('send') }), h('span', { class: 'hide-xs' }, t('de.post')));
    const dlBtn = h('button', { class: 'btn sm', title: t('de.downloadHint'), onclick: () => save(false) }, h('span', { html: icon('download') }), h('span', { class: 'hide-xs' }, t('de.download')));
    const body = h('div', { class: 'de-body' }, h('div', { class: 'de-wait' }, h('span', { class: 'spin' }), t('de.loading')));
    root.replaceChildren(
      h('div', { class: 'an-head glass' },
        h('div', { class: 'an-title' }, h('b', {}, `${isSheet(m.file) ? '📊' : '📝'} ${m.file.name}`), status),
        viewersEl,
        h('div', { class: 'an-actions' }, chatBtn, dlBtn, saveBtn,
          h('button', { class: 'icon-btn', title: t('de.minimize'), html: icon('minus'), onclick: () => setMini(true) }),
          h('button', { class: 'icon-btn', title: t('common.close'), html: icon('x'), onclick: close }))),
      body,
      h('div', { class: 'an-mini glass', onclick: (e) => { if (!e.target.closest('.x')) setMini(false); } },
        h('span', { class: 'ic' }, isSheet(m.file) ? '📊' : '📝'),
        h('div', { class: 'tx' }, h('b', {}, m.file.name), h('small', {}, t('de.miniHint'))),
        h('button', { class: 'btn sm accent' }, t('ann.restore')),
        h('button', { class: 'icon-btn sm x', title: t('common.close'), html: icon('x'), onclick: close })));
    root.classList.remove('hidden', 'mini');
    document.body.classList.add('annot-open');
    document.body.classList.toggle('wb-chat', chatOn());
    function setMini(on) {
      D.mini = on; root.classList.toggle('mini', on);
      document.body.classList.toggle('annot-open', !on); document.body.classList.toggle('annot-mini', on);
      if (on) document.body.classList.remove('wb-chat'); else document.body.classList.toggle('wb-chat', chatOn());
    }
    D.setMini = setMini;
    D.viewers = (list) => {
      viewersEl.replaceChildren(...list.slice(0, 6).map((u) => { const a = ctx.avatar(u, 'sm'); a.title = u.name; return a; }),
        list.length > 1 ? h('small', {}, t('ann.viewing', { n: list.length })) : '');
    };
    D.setStatus = (s) => { status.textContent = s; };
    let savedAt = 0;
    D.touched = (who) => { D.setStatus(who ? t('de.editedBy', { name: who }) : t('de.synced')); };
    D.flush = () => {};

    async function save(post) {
      D.flush();
      toast(t('de.saving'));
      socket.timeout(60000).emit('doc-save', { msgId: m.id, post }, (err, r) => {
        if (err || !r || r.error) return toast(t(r?.error === 'gone' ? 'de.gone' : 'de.saveFail'));
        savedAt = Date.now();
        const a = document.createElement('a'); a.href = r.url; a.download = r.name; document.body.append(a); a.click(); a.remove();
        toast(post && r.posted ? t('de.posted', { name: r.name }) : t('de.downloaded', { name: r.name }));
      });
    }

    socket.timeout(60000).emit('doc-open', { msgId: m.id }, (err, r) => {
      if (D !== sess) return;
      if (err || !r || r.error) { body.replaceChildren(h('div', { class: 'de-wait bad' }, t(r?.error === 'gone' ? 'de.gone' : r?.error === 'unsupported' ? 'de.unsupported' : 'de.openFail'))); D.setStatus(''); return; }
      D.canEdit = r.canEdit; D.state = r.state;
      saveBtn.classList.toggle('hidden', !r.canPost);
      D.setStatus(r.canEdit ? t('de.liveHint') : t('de.readOnly'));
      if (r.state.kind === 'sheet') sheetUI(D, body); else docUI(D, body);
    });
    D.onKeyGlobal = (e) => { if (e.key === 'Escape' && !D.mini && !e.target.closest?.('input,textarea,[contenteditable]')) close(); };
    addEventListener('keydown', D.onKeyGlobal);
  }

  function close() {
    if (!D) return;
    try { D.flush(); } catch {}
    D.ctx.socket.emit('doc-close', { msgId: D.m.id });
    removeEventListener('keydown', D.onKeyGlobal);
    D.off.forEach((f) => f());
    D.root.classList.add('hidden'); D.root.classList.remove('mini'); D.root.replaceChildren();
    document.body.classList.remove('annot-open', 'wb-chat', 'annot-mini');
    D = null;
  }

  function event(type, msgId, p) {
    if (!D || D.m.id !== msgId) return;
    if (type === 'viewers') { D.viewers(p.viewers); D.onViewers?.(p.viewers); }
    if (type === 'cells') D.remoteCells?.(p);
    if (type === 'sheet') D.remoteSheet?.(p);
    if (type === 'blocks') D.remoteBlocks?.(p);
    if (type === 'sel') D.remoteSel?.(p);
  }

  // ================= Bảng tính =================
  function sheetUI(D, body) {
    const { ctx, m } = D; const { t, h, socket } = ctx;
    const st = D.state; let si = Math.max(0, st.sheets.findIndex((x) => !x.hidden));
    const calc = makeCalc(st.sheets, st.names || {});
    let sel = { r: 0, c: 0 }, anchor = null, editing = null;
    const remote = new Map(); // id -> {name,color,si,k}
    const nameBox = h('input', { class: 'de-name', spellcheck: 'false', title: t('de.nameBox') });
    const fx = h('input', { class: 'de-fx', spellcheck: 'false', placeholder: t('de.fxPh'), readonly: D.canEdit ? null : '' });
    const fnHelp = h('button', { class: 'btn sm de-fnb', title: t('de.fnHint') }, 'ƒx');
    const grid = h('div', { class: 'de-grid', tabindex: '0' });
    const tabs = h('div', { class: 'de-tabs' });
    const editor = h('input', { class: 'de-cell-ed hidden', spellcheck: 'false' });
    body.replaceChildren(h('div', { class: 'de-sheet glass' },
      h('div', { class: 'de-bar' }, nameBox, fnHelp, h('span', { class: 'de-fxl' }, 'ƒ'), fx), grid, tabs));
    grid.append(editor);
    let table, tbody, shown = 0, nRows = 0, nCols = 0, covered = new Set(), mergeAt = new Map(), frozen = { r: 0, c: 0, tops: [], lefts: [] };

    fnHelp.onclick = () => ctx.toast(t('de.fnList'), { ms: 9000 });
    const sh = () => st.sheets[si];
    const key = (r, c) => `${r},${c}`;
    const td = (r, c) => tbody?.querySelector(`td[data-k="${r},${c}"]`);
    function build() {
      const s = sh();
      nRows = Math.min(5000, Math.max(s.rows + 40, 80)); nCols = Math.min(104, Math.max(s.cols + 6, 26));
      covered = new Set(); mergeAt = new Map();
      for (const mg of s.merges || []) { mergeAt.set(key(mg.r, mg.c), mg); for (let r = mg.r; r < mg.r + mg.rs; r++) for (let c = mg.c; c < mg.c + mg.cs; c++) if (r !== mg.r || c !== mg.c) covered.add(key(r, c)); }
      const cols = h('colgroup', {}, h('col', { style: 'width:46px' }), ...Array.from({ length: nCols }, (_, c) => h('col', { style: `width:${s.widths?.[c] || 96}px` })));
      const head = h('thead', {}, h('tr', {}, h('th', { class: 'corner' }), ...Array.from({ length: nCols }, (_, c) => h('th', { 'data-c': c }, colName(c)))));
      tbody = h('tbody');
      table = h('table', { class: `de-table${s.noGrid ? ' nogrid' : ''}` }, cols, head, tbody);
      // cố định dòng/cột như trong Excel (Freeze Panes)
      const fz = { ...(s.freeze || { r: 0, c: 0 }) };
      // ô gộp cắt ngang đường cố định: cố định luôn cả ô gộp để không đè lên phần cuộn
      for (const mg of s.merges || []) {
        if (fz.r && mg.r < fz.r && mg.r + mg.rs > fz.r) fz.r = Math.min(mg.r + mg.rs, 50);
        if (fz.c && mg.c < fz.c && mg.c + mg.cs > fz.c) fz.c = Math.min(mg.c + mg.cs, 20);
      }
      frozen = { r: fz.r, c: fz.c, tops: [], lefts: [] };
      let y = 24; for (let r = 0; r < fz.r; r++) { frozen.tops.push(y); y += s.rowH?.[r] || 24; }
      let x = 46; for (let c = 0; c < fz.c; c++) { frozen.lefts.push(x); x += s.widths?.[c] || 96; }
      table.style.width = `${46 + Array.from({ length: nCols }, (_, c) => s.widths?.[c] || 96).reduce((x, y) => x + y, 0)}px`;
      grid.replaceChildren(table, editor);
      grid.scrollTop = 0; grid.scrollLeft = 0;
      shown = 0; more(); fixFrozen();
      paintSel(); renderTabs();
    }
    // đo chiều cao/độ rộng thật của vùng cố định (chữ to, xuống dòng làm dòng cao hơn số trong file)
    function fixFrozen() {
      if (!frozen.r && !frozen.c) return;
      const headH = table.tHead.getBoundingClientRect().height;
      let y = headH;
      for (let r = 0; r < frozen.r; r++) {
        frozen.tops[r] = y;
        const tr = tbody.rows[r]; if (!tr) break;
        tr.cells[0].style.top = `${y}px`;
        for (const cell of tr.querySelectorAll('td.fzr')) cell.style.top = `${y}px`;
        y += tr.getBoundingClientRect().height;
      }
      const ths = tbody.rows[0]?.cells[0]; let x = ths ? ths.getBoundingClientRect().width : 46;
      for (let c = 0; c < frozen.c; c++) { frozen.lefts[c] = x; x += sh().widths?.[c] || 96; }
      for (const cell of tbody.querySelectorAll('td.fzc')) { const c = Number(cell.dataset.k.split(',')[1]); cell.style.left = `${frozen.lefts[c]}px`; }
    }
    function more() {
      const end = Math.min(nRows, shown + 150);
      const frag = document.createDocumentFragment();
      for (let r = shown; r < end; r++) {
        const tr = document.createElement('tr');
        const th = document.createElement('th'); th.textContent = r + 1; th.dataset.r = r; tr.append(th);
        const rh = sh().rowH?.[r]; if (rh) tr.style.height = `${rh}px`;
        if (r < frozen.r) { tr.classList.add('fz'); th.style.top = `${frozen.tops[r]}px`; }
        for (let c = 0; c < nCols; c++) {
          const k = key(r, c); if (covered.has(k)) continue;
          const cell = document.createElement('td'); cell.dataset.k = k;
          const mg = mergeAt.get(k); if (mg) { cell.rowSpan = mg.rs; cell.colSpan = mg.cs; }
          paint(cell, r, c); tr.append(cell);
        }
        frag.append(tr);
      }
      tbody.append(frag); shown = end;
    }
    const styleAt = (r, c) => { const s = sh(); const i = s.sty?.[key(r, c)]; return i == null ? null : s.styles[i]; };
    function cssOf(r, c) {
      const s = styleAt(r, c); const css = [];
      if (s) {
        if (s.b) css.push('font-weight:700'); if (s.i) css.push('font-style:italic');
        if (s.u || s.x) css.push(`text-decoration:${s.u ? 'underline ' : ''}${s.x ? 'line-through' : ''}`);
        if (s.z) css.push(`font-size:${Math.round(s.z * 1.3)}px`);
        if (s.c) css.push(`color:${s.c}`); if (s.bg) css.push(`background:${s.bg}`);
        if (s.h) css.push(`text-align:${s.h === 'fill' || s.h === 'distributed' ? 'left' : s.h}`);
        if (s.v) css.push(`vertical-align:${s.v === 'middle' || s.v === 'center' ? 'middle' : s.v}`);
        if (s.w) css.push('white-space:normal;word-break:break-word;line-height:1.25');
        if (s.n) css.push(`padding-left:${6 + s.n * 9}px`);
      }
      // viền: mỗi ô vẽ cạnh phải + dưới; cạnh trên/trái chỉ vẽ khi ô bên cạnh không vẽ sẵn
      const up = r > 0 ? styleAt(r - 1, c) : null, lf = c > 0 ? styleAt(r, c - 1) : null;
      const sh2 = [];
      const line = (v) => { const m = /^(\d)px (\w+) (#[0-9a-f]{6})$/.exec(v); return m ? [Number(m[1]), m[3]] : [1, '#000']; };
      if (s?.r) { const [w, col] = line(s.r); sh2.push(`inset -${w}px 0 0 ${col}`); }
      if (s?.bo) { const [w, col] = line(s.bo); sh2.push(`inset 0 -${w}px 0 ${col}`); }
      if (s?.t && !up?.bo) { const [w, col] = line(s.t); sh2.push(`inset 0 ${w}px 0 ${col}`); }
      if (s?.l && !lf?.r) { const [w, col] = line(s.l); sh2.push(`inset ${w}px 0 0 ${col}`); }
      if (sh2.length) css.push(`--bd:${sh2.join(',')}`);
      if (r < frozen.r) css.push(`position:sticky;top:${frozen.tops[r]}px;z-index:2`);
      if (c < frozen.c) css.push(`position:sticky;left:${frozen.lefts[c]}px;z-index:${r < frozen.r ? 3 : 2}`);
      return css.join(';');
    }
    function paint(cell, r, c) {
      cell.style.cssText = cssOf(r, c);
      const fz = `${r < frozen.r ? ' fzr' : ''}${c < frozen.c ? ' fzc' : ''}`;
      const raw = sh().cells[key(r, c)];
      if (raw == null || raw === '') { cell.textContent = ''; cell.className = fz.trim(); return; }
      const v = calc.value(si, r, c);
      cell.textContent = show(v, sh().fmt?.[key(r, c)]);
      // như Excel: chữ dài tràn sang ô trống bên phải (không xuống dòng, không phải số)
      const st0 = styleAt(r, c);
      const spill = typeof v === 'string' && !st0?.w && (!st0?.h || st0.h === 'left') && !mergeAt.has(key(r, c))
        && (sh().cells[key(r, c + 1)] == null || sh().cells[key(r, c + 1)] === '') && c + 1 < nCols;
      cell.className = `${typeof v === 'number' ? 'n' : ''}${isErr(v) ? ' err' : ''}${String(raw).startsWith('=') ? ' f' : ''}${fz}${spill ? ' spill' : ''}`;
    }
    function repaintAll() { calc.reset(); for (const cell of tbody.querySelectorAll('td')) { const [r, c] = cell.dataset.k.split(',').map(Number); paint(cell, r, c); } }
    grid.addEventListener('scroll', () => { if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 400 && shown < nRows) more(); hideEditorIfOff(); });
    function renderTabs() {
      tabs.replaceChildren(...st.sheets.map((s, i) => (s.hidden ? '' : h('button', { class: `de-tab${i === si ? ' on' : ''}`, onclick: () => { commit(); si = i; sel = { r: 0, c: 0 }; anchor = null; build(); } }, s.name))),
        D.canEdit ? h('button', { class: 'de-tab add', title: t('de.addSheet'), onclick: () => { const n = prompt(t('de.sheetName'), `Sheet${st.sheets.length + 1}`); if (n) socket.emit('doc-sheet', { msgId: m.id, name: n }); } }, '+') : '');
    }
    const range = () => { const a = anchor || sel; return { r0: Math.min(a.r, sel.r), r1: Math.max(a.r, sel.r), c0: Math.min(a.c, sel.c), c1: Math.max(a.c, sel.c) }; };
    function paintSel(emit = true) {
      for (const x of tbody.querySelectorAll('td.sel,td.cur')) x.classList.remove('sel', 'cur');
      const g = range();
      if (g.r1 - g.r0 + g.c1 - g.c0 < 2000) for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) td(r, c)?.classList.add('sel');
      const cur = td(sel.r, sel.c); cur?.classList.add('cur');
      nameBox.value = g.r0 === g.r1 && g.c0 === g.c1 ? `${colName(sel.c)}${sel.r + 1}` : `${colName(g.c0)}${g.r0 + 1}:${colName(g.c1)}${g.r1 + 1}`;
      if (document.activeElement !== fx) fx.value = rawOf(sel.r, sel.c);
      if (emit) socket.emit('doc-sel', { msgId: m.id, sel: { si, k: key(sel.r, sel.c) } });
      paintRemote();
    }
    const rawOf = (r, c) => { const v = sh().cells[key(r, c)]; return v == null ? '' : String(v); };
    function scrollTo(r, c) {
      while (r >= shown && shown < nRows) more();
      const cell = td(r, c); if (!cell) return;
      const gr = grid.getBoundingClientRect(), cr = cell.getBoundingClientRect();
      if (cr.top < gr.top + 30) grid.scrollTop -= gr.top + 30 - cr.top;
      else if (cr.bottom > gr.bottom - 4) grid.scrollTop += cr.bottom - gr.bottom + 4;
      if (cr.left < gr.left + 46) grid.scrollLeft -= gr.left + 46 - cr.left;
      else if (cr.right > gr.right - 4) grid.scrollLeft += cr.right - gr.right + 4;
    }
    function go(r, c, extend) {
      r = Math.max(0, Math.min(nRows - 1, r)); c = Math.max(0, Math.min(nCols - 1, c));
      if (covered.has(key(r, c))) { for (const [k, mg] of mergeAt) if (r >= mg.r && r < mg.r + mg.rs && c >= mg.c && c < mg.c + mg.cs) { const [mr, mc] = k.split(',').map(Number); r = mr; c = mc; } }
      if (extend) anchor ||= { ...sel }; else anchor = null;
      sel = { r, c }; scrollTo(r, c); paintSel();
    }
    // ---------- ghi thay đổi ----------
    const pending = [];
    let sendT = null;
    function setCells(list) { // [[r,c,raw]]
      if (!D.canEdit || !list.length) return;
      const s = sh();
      for (const [r, c, raw] of list) {
        const k = key(r, c); const v = raw === '' || raw == null ? '' : raw;
        if (v === '') delete s.cells[k]; else s.cells[k] = v;
        s.rows = Math.max(s.rows, r + 1); s.cols = Math.max(s.cols, c + 1);
        pending.push([si, k, v]);
      }
      repaintAll(); paintSel();
      clearTimeout(sendT); sendT = setTimeout(flushCells, 120);
      D.touched();
    }
    function flushCells() { clearTimeout(sendT); if (pending.length) socket.emit('doc-cells', { msgId: m.id, cells: pending.splice(0) }); }
    D.flush = () => { commit(); flushCells(); };
    D.remoteCells = (p) => {
      for (const [s, k, v] of p.cells) { const S = st.sheets[s]; if (!S) continue; if (v === '' || v == null) delete S.cells[k]; else S.cells[k] = v; const [r, c] = k.split(',').map(Number); S.rows = Math.max(S.rows, r + 1); S.cols = Math.max(S.cols, c + 1); }
      repaintAll(); paintSel(false);
      D.touched(p.by);
    };
    D.remoteSheet = (p) => { if (!st.sheets.some((s) => s.name === p.name)) st.sheets.push({ name: p.name, cells: {}, rows: 0, cols: 0, widths: [], merges: [] }); renderTabs(); };
    D.remoteSel = (p) => { if (p.sel?.k) remote.set(p.id, { ...p.sel, name: p.name, color: p.color }); paintRemote(); };
    D.onViewers = (list) => { const ids = new Set(list.map((u) => u.id)); for (const id of [...remote.keys()]) if (!ids.has(id)) remote.delete(id); paintRemote(); };
    function paintRemote() {
      for (const x of tbody.querySelectorAll('td.rsel')) { x.classList.remove('rsel'); x.style.removeProperty('--rc'); x.removeAttribute('data-who'); }
      for (const p of remote.values()) { if (p.si !== si) continue; const [r, c] = p.k.split(',').map(Number); const cell = td(r, c); if (cell) { cell.classList.add('rsel'); cell.style.setProperty('--rc', p.color || '#7c4dff'); cell.dataset.who = p.name; } }
    }
    // ---------- sửa ô ----------
    function startEdit(initial) {
      if (!D.canEdit) return ctx.toast(t('de.readOnly'));
      const cell = td(sel.r, sel.c); if (!cell) return;
      editing = { r: sel.r, c: sel.c };
      const gr = grid.getBoundingClientRect(), cr = cell.getBoundingClientRect();
      Object.assign(editor.style, { left: `${cr.left - gr.left + grid.scrollLeft}px`, top: `${cr.top - gr.top + grid.scrollTop}px`, minWidth: `${cr.width}px`, height: `${cr.height}px` });
      editor.value = initial ?? rawOf(sel.r, sel.c);
      editor.classList.remove('hidden'); editor.focus();
      editor.setSelectionRange(editor.value.length, editor.value.length);
    }
    function commit() {
      if (!editing) return;
      const { r, c } = editing; editing = null;
      editor.classList.add('hidden');
      const v = editor.value;
      if (v !== rawOf(r, c)) setCells([[r, c, v]]);
      grid.focus({ preventScroll: true });
    }
    function cancel() { editing = null; editor.classList.add('hidden'); grid.focus({ preventScroll: true }); }
    function hideEditorIfOff() { /* trình sửa nằm trong vùng cuộn nên tự đi theo ô */ }
    const wantsRef = () => editing && /^=/.test(editor.value) && /[=(,+\-*/^&<>:]\s*$/.test(editor.value.slice(0, editor.selectionStart));
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commit(); go(sel.r + (e.shiftKey ? -1 : 1), sel.c); }
      else if (e.key === 'Tab') { e.preventDefault(); commit(); go(sel.r, sel.c + (e.shiftKey ? -1 : 1)); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
    });
    editor.addEventListener('input', () => { fx.value = editor.value; });
    editor.addEventListener('blur', () => setTimeout(() => { if (editing && document.activeElement !== editor && document.activeElement !== fx) commit(); }, 0));
    fx.addEventListener('focus', () => { if (!D.canEdit) return; if (!editing) { editing = { r: sel.r, c: sel.c }; editor.value = rawOf(sel.r, sel.c); } });
    fx.addEventListener('input', () => { editor.value = fx.value; });
    fx.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); editor.value = fx.value; commit(); go(sel.r + 1, sel.c); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fx.value = rawOf(sel.r, sel.c); cancel(); }
    });
    nameBox.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return; e.preventDefault();
      const mm = /^\s*([A-Za-z]{1,3})(\d{1,5})\s*$/.exec(nameBox.value); if (mm) go(Number(mm[2]) - 1, colNum(mm[1]));
      grid.focus({ preventScroll: true });
    });
    // chuột: chọn ô, kéo chọn vùng, bấm khi đang gõ công thức thì chèn địa chỉ ô
    let dragging = false;
    grid.addEventListener('mousedown', (e) => {
      const cell = e.target.closest('td'); const th = e.target.closest('th');
      if (!cell && !th) return;
      if (cell) {
        const [r, c] = cell.dataset.k.split(',').map(Number);
        if (wantsRef()) { e.preventDefault(); const ref = `${colName(c)}${r + 1}`; const p = editor.selectionStart; editor.value = editor.value.slice(0, p) + ref + editor.value.slice(editor.selectionEnd); fx.value = editor.value; editor.focus(); editor.setSelectionRange(p + ref.length, p + ref.length); return; }
        if (editing) commit();
        e.preventDefault(); grid.focus({ preventScroll: true });
        go(r, c, e.shiftKey); dragging = true;
      } else if (th.dataset.c != null && !editing) { anchor = { r: 0, c: Number(th.dataset.c) }; sel = { r: Math.max(sh().rows - 1, 0), c: Number(th.dataset.c) }; paintSel(); }
      else if (th.dataset.r != null && !editing) { anchor = { r: Number(th.dataset.r), c: 0 }; sel = { r: Number(th.dataset.r), c: Math.max(sh().cols - 1, 0) }; paintSel(); }
    });
    grid.addEventListener('mouseover', (e) => { if (!dragging) return; const cell = e.target.closest('td'); if (!cell) return; const [r, c] = cell.dataset.k.split(',').map(Number); anchor ||= { ...sel }; sel = { r, c }; paintSel(); });
    const up = () => { dragging = false; }; addEventListener('mouseup', up); D.off.push(() => removeEventListener('mouseup', up));
    grid.addEventListener('dblclick', (e) => { if (e.target.closest('td')) startEdit(); });
    grid.addEventListener('keydown', (e) => {
      if (editing || e.target !== grid) return;
      const k = e.key; const mod = e.ctrlKey || e.metaKey;
      const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
      if (mv) { e.preventDefault(); return go(sel.r + mv[0], sel.c + mv[1], e.shiftKey); }
      if (k === 'Enter') { e.preventDefault(); return e.shiftKey ? go(sel.r - 1, sel.c) : startEdit(); }
      if (k === 'Tab') { e.preventDefault(); return go(sel.r, sel.c + (e.shiftKey ? -1 : 1)); }
      if (k === 'F2') { e.preventDefault(); return startEdit(); }
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); const g = range(); const list = []; for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) if (rawOf(r, c) !== '') list.push([r, c, '']); return setCells(list); }
      if (mod && k.toLowerCase() === 'a') { e.preventDefault(); anchor = { r: 0, c: 0 }; sel = { r: Math.max(sh().rows - 1, 0), c: Math.max(sh().cols - 1, 0) }; return paintSel(); }
      if (!mod && k.length === 1) { e.preventDefault(); startEdit(k); }
    });
    // sao chép / dán dạng bảng (tương thích Excel, Google Sheets)
    document.addEventListener('copy', onCopy); document.addEventListener('paste', onPaste); document.addEventListener('cut', onCut);
    D.off.push(() => { document.removeEventListener('copy', onCopy); document.removeEventListener('paste', onPaste); document.removeEventListener('cut', onCut); });
    function onCopy(e) {
      if (document.activeElement !== grid) return;
      const g = range(); const rows = [];
      for (let r = g.r0; r <= g.r1; r++) { const row = []; for (let c = g.c0; c <= g.c1; c++) row.push(show(calc.value(si, r, c))); rows.push(row.join('\t')); }
      e.clipboardData.setData('text/plain', rows.join('\n')); e.preventDefault();
    }
    function onCut(e) { if (document.activeElement !== grid) return; onCopy(e); const g = range(); const list = []; for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) list.push([r, c, '']); setCells(list); }
    function onPaste(e) {
      if (document.activeElement !== grid || !D.canEdit) return;
      const text = e.clipboardData.getData('text/plain'); if (!text) return; e.preventDefault();
      const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').slice(0, 2000).map((l) => l.split('\t').slice(0, 100));
      const list = []; rows.forEach((row, i) => row.forEach((v, j) => list.push([sel.r + i, sel.c + j, v])));
      setCells(list.filter(([r, c]) => r < 5000 && c < 104));
      anchor = { ...sel }; sel = { r: sel.r + rows.length - 1, c: sel.c + Math.max(...rows.map((r) => r.length)) - 1 };
      if (sel.r >= nRows || sel.c >= nCols) build(); else paintSel();
    }
    build();
    grid.focus({ preventScroll: true });
  }

  // ================= Văn bản Word =================
  function docUI(D, body) {
    const { ctx, m } = D; const { t, h, socket } = ctx;
    const st = D.state;
    const ed = h('div', { class: 'de-page', contenteditable: D.canEdit ? 'true' : 'false', spellcheck: 'false' });
    const cmd = (c, v) => () => { ed.focus(); document.execCommand(c, false, v); queue(); };
    const B = (label, title, fn, cls = '') => h('button', { class: `de-tb ${cls}`, title, onmousedown: (e) => e.preventDefault(), onclick: fn }, label);
    const fmtSel = h('select', { class: 'de-fmt', title: t('de.style'), onchange: (e) => { cmd('formatBlock', e.target.value)(); e.target.value = 'p'; } },
      h('option', { value: 'p' }, t('de.normal')), h('option', { value: 'h1' }, t('de.h1')), h('option', { value: 'h2' }, t('de.h2')), h('option', { value: 'h3' }, t('de.h3')), h('option', { value: 'blockquote' }, t('de.quote')));
    const bar = h('div', { class: 'de-toolbar glass' },
      B('↶', t('de.undo'), cmd('undo')), B('↷', t('de.redo'), cmd('redo')), h('i', { class: 'sep' }), fmtSel, h('i', { class: 'sep' }),
      B(h('b', {}, 'B'), t('de.bold'), cmd('bold')), B(h('i', {}, 'I'), t('de.italic'), cmd('italic')), B(h('u', {}, 'U'), t('de.underline'), cmd('underline')), B(h('s', {}, 'S'), t('de.strike'), cmd('strikeThrough')),
      h('i', { class: 'sep' }), B('•≡', t('de.bullets'), cmd('insertUnorderedList')), B('1.≡', t('de.numbers'), cmd('insertOrderedList')),
      h('i', { class: 'sep' }), B('⯇≡', t('de.left'), cmd('justifyLeft')), B('≡', t('de.center'), cmd('justifyCenter')), B('≡⯈', t('de.right'), cmd('justifyRight')), B('☰', t('de.justify'), cmd('justifyFull')),
      h('i', { class: 'sep' }), B('⊞', t('de.table'), () => { ed.focus(); document.execCommand('insertHTML', false, '<table><tbody><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>'); queue(); }),
      B('—', t('de.hr'), () => { ed.focus(); document.execCommand('insertHorizontalRule'); queue(); }),
      B('⌫ƒ', t('de.clearFmt'), cmd('removeFormat')));
    body.replaceChildren(h('div', { class: 'de-doc' }, D.canEdit ? bar : '', h('div', { class: 'de-scroll' }, ed)));
    document.execCommand('defaultParagraphSeparator', false, 'p');
    document.execCommand('styleWithCSS', false, false);

    const newId = () => Math.random().toString(36).slice(2, 10);
    const outer = (el) => { const c = el.cloneNode(true); c.removeAttribute('data-b'); c.removeAttribute('data-who'); c.classList.remove('rsel'); if (!c.classList.length) c.removeAttribute('class'); c.style.removeProperty('--rc'); if (!c.getAttribute('style')) c.removeAttribute('style'); return c.outerHTML; };
    const mk = (id, html) => { const tpl = document.createElement('template'); tpl.innerHTML = html || '<p><br></p>'; let el = tpl.content.firstElementChild; if (!el) { el = document.createElement('p'); el.innerHTML = '<br>'; } el.dataset.b = id; return el; };
    let snap = new Map();
    function render() {
      ed.replaceChildren(...st.order.map((id) => mk(id, st.blocks[id])));
      snap = new Map([...ed.children].map((el) => [el.dataset.b, outer(el)]));
    }
    render();
    // gom thay đổi: chuẩn hoá khối, gửi khối đổi và thứ tự mới
    let qT = null;
    const queue = () => { clearTimeout(qT); qT = setTimeout(sync, 260); };
    function normalize() {
      for (const n of [...ed.childNodes]) {
        if (n.nodeType === 3) { if (!n.textContent.trim()) { n.remove(); continue; } const p = document.createElement('p'); n.replaceWith(p); p.append(n); }
        else if (n.nodeType === 1 && /^(BR|SPAN|B|I|U|STRONG|EM|A|FONT)$/.test(n.tagName)) { const p = document.createElement('p'); n.replaceWith(p); p.append(n); }
      }
      const seen = new Set();
      for (const el of ed.children) { if (!el.dataset.b || seen.has(el.dataset.b)) el.dataset.b = newId(); seen.add(el.dataset.b); }
      if (!ed.children.length) { const p = mk(newId(), '<p><br></p>'); ed.append(p); }
    }
    function sync() {
      clearTimeout(qT); if (!D.canEdit) return;
      normalize();
      const order = [...ed.children].map((el) => el.dataset.b);
      const blocks = {};
      for (const el of ed.children) { const o = outer(el); if (snap.get(el.dataset.b) !== o) blocks[el.dataset.b] = o; }
      const orderChanged = order.length !== st.order.length || order.some((id, i) => st.order[i] !== id);
      if (!orderChanged && !Object.keys(blocks).length) return;
      for (const [id, o] of Object.entries(blocks)) { st.blocks[id] = o; }
      st.order = order;
      snap = new Map([...ed.children].map((el) => [el.dataset.b, outer(el)]));
      socket.emit('doc-blocks', { msgId: m.id, order: orderChanged ? order : undefined, blocks });
      D.touched();
    }
    D.flush = sync;
    let lastType = { b: null, t: 0 };
    const typing = (id) => lastType.b === id && Date.now() - lastType.t < 4000;
    ed.addEventListener('input', () => { lastType = { b: caretBlock(), t: Date.now() }; queue(); });
    ed.addEventListener('paste', (e) => { // dán chữ thuần để tránh rác định dạng từ trang web
      const html = e.clipboardData.getData('text/html'); const text = e.clipboardData.getData('text/plain');
      if (!html && !text) return; e.preventDefault();
      if (html) { const tpl = document.createElement('template'); tpl.innerHTML = html; tpl.content.querySelectorAll('script,style,meta,link,img,iframe,svg').forEach((x) => x.remove()); tpl.content.querySelectorAll('*').forEach((x) => { for (const a of [...x.attributes]) if (!/^(href|colspan)$/.test(a.name)) x.removeAttribute(a.name); }); document.execCommand('insertHTML', false, tpl.innerHTML); }
      else document.execCommand('insertText', false, text);
      queue();
    });
    const caretBlock = () => { const s = getSelection(); if (!s.rangeCount || !ed.contains(s.anchorNode)) return null; let n = s.anchorNode; while (n && n.parentNode !== ed) n = n.parentNode; return n?.dataset?.b || null; };
    let lastB = null;
    const onSelChange = () => { const b = caretBlock(); if (b && b !== lastB) { lastB = b; socket.emit('doc-sel', { msgId: m.id, sel: { b } }); applyHeld(); } };
    document.addEventListener('selectionchange', onSelChange); D.off.push(() => document.removeEventListener('selectionchange', onSelChange));
    // thay đổi của người khác: khối mình đang gõ thì giữ lại, áp khi con trỏ rời khối
    const held = {};
    function applyHeld() { const cur = caretBlock(); for (const id of Object.keys(held)) if (id !== cur || !typing(id)) { const el = ed.querySelector(`[data-b="${CSS.escape(id)}"]`); if (el && outer(el) === snap.get(id)) { const n = mk(id, held[id]); el.replaceWith(n); snap.set(id, outer(n)); } delete held[id]; } paintRemote(); }
    D.remoteBlocks = (p) => {
      sync();
      const cur = document.activeElement === ed ? caretBlock() : null;
      for (const [id, html] of Object.entries(p.blocks || {})) {
        st.blocks[id] = html;
        const el = ed.querySelector(`[data-b="${CSS.escape(id)}"]`);
        if (el && id === cur && typing(id)) { held[id] = html; setTimeout(applyHeld, 4200); continue; }
        const n = mk(id, html);
        if (el) el.replaceWith(n); else ed.append(n);
        snap.set(id, outer(n));
      }
      if (p.order) {
        st.order = p.order;
        const map = new Map([...ed.children].map((el) => [el.dataset.b, el]));
        let prev = null;
        for (const id of p.order) {
          let el = map.get(id);
          if (!el) { el = mk(id, st.blocks[id]); snap.set(id, outer(el)); }
          map.delete(id);
          const want = prev ? prev.nextSibling : ed.firstChild;
          if (want !== el) ed.insertBefore(el, want);
          prev = el;
        }
        for (const [id, el] of map) { if (id === cur) continue; el.remove(); snap.delete(id); }
      }
      paintRemote(); D.touched(p.by);
    };
    const remote = new Map();
    D.remoteSel = (p) => { if (p.sel?.b) remote.set(p.id, { b: p.sel.b, name: p.name, color: p.color }); paintRemote(); };
    D.onViewers = (list) => { const ids = new Set(list.map((u) => u.id)); for (const id of [...remote.keys()]) if (!ids.has(id)) remote.delete(id); paintRemote(); };
    function paintRemote() {
      for (const x of ed.querySelectorAll('.rsel')) { x.classList.remove('rsel'); x.style.removeProperty('--rc'); x.removeAttribute('data-who'); if (!x.classList.length) x.removeAttribute('class'); if (!x.getAttribute('style')) x.removeAttribute('style'); }
      for (const p of remote.values()) { const el = ed.querySelector(`[data-b="${CSS.escape(p.b)}"]`); if (el) { el.classList.add('rsel'); el.style.setProperty('--rc', p.color || '#7c4dff'); el.dataset.who = p.name; } }
    }
    if (D.canEdit) ed.focus();
  }

  // kết nối lại: gửi các sửa đổi làm lúc mất mạng (app.js giữ hộ), rồi nhận thay đổi của người khác
  function rejoin(flush) {
    if (!D?.state) return;
    const sess = D, { socket, S } = D.ctx;
    socket.emit('doc-open', { msgId: D.m.id }, (a) => {
      if (D !== sess || !a || a.error) return;
      flush();
      socket.emit('doc-open', { msgId: sess.m.id }, (r) => {
        if (D !== sess || !r?.state) return;
        if (r.state.kind === 'sheet') {
          r.state.sheets.forEach((s) => D.remoteSheet?.({ name: s.name }));
          const cells = [];
          r.state.sheets.forEach((s, i) => { const mine = D.state.sheets[i]?.cells || {}; for (const k of new Set([...Object.keys(mine), ...Object.keys(s.cells)])) if (mine[k] !== s.cells[k]) cells.push([i, k, s.cells[k] ?? '']); });
          if (cells.length) D.remoteCells?.({ cells, by: S.me?.name });
        } else {
          const blocks = {}; for (const [k, v] of Object.entries(r.state.blocks)) if (D.state.blocks[k] !== v) blocks[k] = v;
          D.remoteBlocks?.({ order: r.state.order, blocks, by: S.me?.name });
        }
      });
    });
  }
  window.PMDoc = { rejoin, open, close, event, isOffice, current: () => D };
})();
