/* サーバー通信・画面部品の共通処理 */
(function () {
  'use strict';
  const KEY = 'souba.token'; // 同じドメインの他のアプリと混ざらないよう接頭辞を付ける
  const cfg = window.APP_CONFIG || {};

  function store(area, op, k, v) {
    try { return op === 'get' ? window[area].getItem(k) : op === 'set' ? window[area].setItem(k, v) : window[area].removeItem(k); } catch (e) { return null; }
  }
  const token = {
    get: () => store('sessionStorage', 'get', KEY) || store('localStorage', 'get', KEY) || '',
    set: (t, keep) => { token.clear(); store(keep ? 'localStorage' : 'sessionStorage', 'set', KEY, t); },
    clear: () => { store('sessionStorage', 'del', KEY); store('localStorage', 'del', KEY); }
  };
  const pref = {
    get: (k, d) => store('localStorage', 'get', 'souba.' + k) || d,
    set: (k, v) => store('localStorage', 'set', 'souba.' + k, v)
  };

  class ApiError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

  async function call(action, params) {
    if (!cfg.GAS_URL) throw new ApiError('CONFIG', 'サーバーのURL（GAS_URL）が設定されていません。');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 150000);
    let body;
    try {
      // text/plain で送り、GASが対応していない事前確認（プリフライト）を避ける
      const res = await fetch(cfg.GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: token.get(), params: params || {} }), signal: ctl.signal });
      body = await res.json();
    } catch (e) {
      throw new ApiError('NETWORK', e.name === 'AbortError' ? '応答に時間がかかりすぎました。もう一度お試しください。' : 'サーバーにつながりませんでした。通信状態を確認してください。');
    } finally { clearTimeout(timer); }
    if (!body.ok) {
      if (body.code === 'AUTH' && token.get()) { token.clear(); window.dispatchEvent(new CustomEvent('souba:signedout')); }
      if (body.code === 'MUST_CHANGE') window.dispatchEvent(new CustomEvent('souba:mustchange'));
      throw new ApiError(body.code, body.message);
    }
    return body.data;
  }

  /** 要素を作る。文字は必ずテキストとして入れるので、入力内容がHTMLとして動くことはない */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.entries(v).forEach(([p, x]) => el.style.setProperty(p, x));
      else if (['checked', 'value', 'disabled', 'selected', 'open'].includes(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    kids.flat(9).forEach((c) => { if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c)); });
    return el;
  }

  function toast(msg, bad) {
    const box = document.getElementById('toasts');
    const el = h('div', { class: 'toast' + (bad ? ' toast-bad' : ''), role: bad ? 'alert' : 'status' }, msg);
    box.replaceChildren(el); // 重なって画面をふさがないよう、常に最新の1件だけ
    setTimeout(() => el.remove(), bad ? 8000 : 4500);
  }

  /** 処理中はボタンを止め、失敗したら理由を出す */
  async function busy(btn, label, fn) {
    if (btn.disabled) return undefined;
    const nodes = [...btn.childNodes];
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    if (label) btn.textContent = label;
    try { return await fn(); } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      toast(e instanceof ApiError ? e.message : '画面の処理で問題が起きました。読み込み直してお試しください。', true);
      return undefined;
    } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); if (label) btn.replaceChildren(...nodes); }
  }

  const fmt = {
    yen(v) {
      if (v === null || v === undefined) return '―';
      const man = Math.round(v / 10000);
      if (man >= 10000) return Math.floor(man / 10000) + '億' + (man % 10000 ? (man % 10000).toLocaleString() + '万' : '') + '円';
      return man >= 1 ? man.toLocaleString() + '万円' : Math.round(v).toLocaleString() + '円';
    },
    rent: (v) => (v >= 10000 ? Math.round(v / 1000) / 10 + '万円' : Math.round(v).toLocaleString() + '円'),
    date: (iso) => new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' }),
    quarter: (q) => String(q).replace(/(\d{4})Q(\d)/, (a, y, n) => y + '年' + ((n - 1) * 3 + 1) + '〜' + n * 3 + '月')
  };

  function b64ToBytes(b64) {
    const s = atob(b64), a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  /** 長辺1600pxのJPEGに縮小する。撮影場所などの付加情報（EXIF）もここで消える */
  async function shrinkImage(file) {
    if (!/^image\//.test(file.type) && !/\.(heic|heif)$/i.test(file.name)) throw new ApiError('INPUT', '画像ファイルを選んでください。');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((ok, ng) => { img.onload = ok; img.onerror = () => ng(new ApiError('INPUT', 'この画像は開けませんでした。JPEGかPNGでお試しください。')); img.src = url; });
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', 0.86);
      return { mime: 'image/jpeg', data: dataUrl.split(',')[1], preview: dataUrl };
    } finally { URL.revokeObjectURL(url); }
  }

  window.Souba = { call, token, pref, h, toast, busy, fmt, download, b64ToBytes, shrinkImage, ApiError, version: cfg.APP_VERSION || '未設定', ready: !!cfg.GAS_URL };
})();
