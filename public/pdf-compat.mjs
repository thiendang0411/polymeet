// Bổ sung các hàm mà pdf.js cần nhưng Safari trên iPad/iPhone đời cũ chưa có.
if (!Promise.withResolvers) Promise.withResolvers = function () { let resolve, reject; const promise = new this((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
if (!Promise.try) Promise.try = function (fn, ...args) { return new this((ok) => ok(fn(...args))); };
if (!URL.parse) URL.parse = (u, base) => { try { return new URL(u, base); } catch { return null; } };
if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) {
  ReadableStream.prototype[Symbol.asyncIterator] = async function* () {
    const reader = this.getReader();
    try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } finally { reader.releaseLock(); }
  };
}
