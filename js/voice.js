/* 音声入力（間があいても途切れない）と、読み上げ */
(function () {
  'use strict';
  const { h, toast, call, b64ToBytes } = window.Souba;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let current = null;

  /**
   * ブラウザの音声認識は、数秒の沈黙や約1分で勝手に終わる。
   * 「止める」を押すまでは、終わるたびに自動で再開し、確定前の言葉も捨てずに残す。
   */
  function listen(input, btn) {
    if (current) { const same = current.btn === btn; current.stop(); if (same) return; }
    if (!Rec) { toast('このブラウザは音声入力に対応していません。ChromeかSafariでお試しください。', true); return; }
    let wanted = true, rec = null, pending = '', quickEnds = 0, startedAt = 0, timer = 0, base = input.value;
    const android = /Android/i.test(navigator.userAgent);
    const label = btn.textContent;
    const sep = input.tagName === 'TEXTAREA' ? '' : ' ';

    const show = (text, interim) => {
      const max = input.maxLength > 0 ? input.maxLength : 5000;
      input.value = (base + (base && text ? sep : '') + text).slice(0, max);
      input.classList.toggle('hearing', !!interim);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const commit = (text) => { if (text) { show(text, false); base = input.value; } pending = ''; };

    function start() {
      if (!wanted) return;
      rec = new Rec();
      rec.lang = 'ja-JP'; rec.interimResults = true;
      rec.continuous = !android; // Androidは連続認識で同じ言葉が重なるため、一文ごとに再開する
      let done = 0;
      rec.onresult = (e) => {
        quickEnds = 0;
        let interim = '';
        for (let i = done; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) { commit(t); done = i + 1; } else interim += t;
        }
        pending = interim;
        if (interim) show(interim, true);
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('マイクの使用が許可されていません。ブラウザの設定で許可してください。', true); stop(); }
        else if (e.error === 'audio-capture') { toast('マイクが見つかりません。', true); stop(); }
        // no-speech（沈黙）・network・aborted は onend で再開する
      };
      rec.onend = () => {
        commit(pending);
        if (!wanted) return;
        quickEnds = Date.now() - startedAt < 700 ? quickEnds + 1 : 0;
        if (quickEnds > 8) { toast('音声入力を続けられませんでした。通信状態を確認して、もう一度押してください。', true); stop(); return; }
        timer = setTimeout(start, quickEnds ? Math.min(2000, 250 * quickEnds) : 60);
      };
      startedAt = Date.now();
      try { rec.start(); } catch (e) { timer = setTimeout(start, 400); }
    }
    function stop() {
      if (!wanted) return;
      wanted = false; clearTimeout(timer); commit(pending);
      input.classList.remove('hearing');
      const r = rec;
      if (r) { r.onresult = r.onend = r.onerror = null; try { r.stop(); } catch (e) { /* すでに停止 */ } }
      btn.textContent = label; btn.setAttribute('aria-pressed', 'false');
      current = null;
    }
    current = { stop, btn };
    btn.textContent = '止める'; btn.setAttribute('aria-pressed', 'true');
    input.focus({ preventScroll: true });
    start();
  }

  const micButton = (input) => h('button', { type: 'button', class: 'btn-quiet mic', 'aria-pressed': 'false', 'aria-label': '声で入力', onclick: (e) => listen(input, e.currentTarget) }, '声で入力');
  const stopListening = () => { if (current) current.stop(); };

  /* ---------- 読み上げ ---------- */
  const audio = new Audio();
  let session = 0, onState = null;
  const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

  /** 短い文をまとめて、1回180字以内のかたまりにする */
  function chunks(sentences) {
    const out = [];
    sentences.join('').split(/(?<=[。！？\n])/).map((s) => s.trim()).filter(Boolean).forEach((s) => {
      while (s.length > 180) { out.push(s.slice(0, 180)); s = s.slice(180); }
      if (out.length && (out[out.length - 1] + s).length <= 180) out[out.length - 1] += s; else out.push(s);
    });
    return out;
  }

  function stopSpeaking() {
    session++; audio.pause();
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (onState) { onState(false); onState = null; }
  }

  const playOne = (id, wav) => new Promise((ok, ng) => {
    const url = URL.createObjectURL(new Blob([b64ToBytes(wav)], { type: 'audio/wav' }));
    const end = (fn) => () => { clearInterval(t); URL.revokeObjectURL(url); fn(); };
    const t = setInterval(() => { if (id !== session) end(ok)(); }, 200);
    audio.onended = end(ok); audio.onerror = end(() => ng(new Error('audio')));
    audio.src = url; audio.play().catch(end(() => ng(new Error('play'))));
  });

  function speakLocally(id, text) {
    return new Promise((ok) => {
      if (!window.speechSynthesis) { ok(); return; }
      const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; u.onend = u.onerror = ok; speechSynthesis.speak(u);
    });
  }

  /** state(true/false) で再生中かどうかを知らせる。作った音声は cache にためて保存に使う */
  async function speak(sentences, cache, state) {
    stopSpeaking();
    const id = ++session, list = chunks(sentences);
    onState = state; state(true);
    audio.src = SILENCE; audio.play().catch(() => {}); // iPhoneは押した瞬間に一度鳴らさないと後から再生できない
    const get = (i) => (cache[list[i]] = cache[list[i]] || call('tts', { text: list[i] }).then((r) => r.data).catch((e) => { delete cache[list[i]]; throw e; }));
    try {
      for (let i = 0; i < list.length && id === session; i++) {
        let wav = null;
        try { wav = await get(i); } catch (e) {
          if (id !== session) return;
          toast(e.message + ' 端末の音声で続けます。', true);
          for (; i < list.length && id === session; i++) await speakLocally(id, list[i]);
          break;
        }
        if (i + 1 < list.length) get(i + 1).catch(() => {}); // 次を先に作って間をあけない
        if (id === session) await playOne(id, wav);
      }
    } catch (e) { if (id === session) toast('音声を再生できませんでした。もう一度押してください。', true); }
    if (id === session) stopSpeaking();
  }

  /** 分割したWAVを1つにつなぐ */
  async function buildWav(sentences, cache) {
    const pcm = []; let head = null;
    for (const text of chunks(sentences)) {
      const bytes = b64ToBytes(await (cache[text] = cache[text] || call('tts', { text }).then((r) => r.data).catch((e) => { delete cache[text]; throw e; })));
      const v = new DataView(bytes.buffer);
      let p = 12, fmtAt = 0;
      while (p + 8 <= bytes.length) {
        const id = String.fromCharCode(...bytes.slice(p, p + 4)), size = Math.min(v.getUint32(p + 4, true), bytes.length - p - 8);
        if (id === 'fmt ') fmtAt = p + 8;
        if (id === 'data') { pcm.push(bytes.slice(p + 8, p + 8 + size)); break; }
        p += 8 + size + (size % 2);
      }
      if (!head) head = bytes.slice(fmtAt, fmtAt + 16);
    }
    const total = pcm.reduce((n, b) => n + b.length, 0);
    const out = new Uint8Array(44 + total), d = new DataView(out.buffer), put = (at, s) => [...s].forEach((c, i) => { out[at + i] = c.charCodeAt(0); });
    put(0, 'RIFF'); d.setUint32(4, 36 + total, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); out.set(head, 20); put(36, 'data'); d.setUint32(40, total, true);
    let at = 44; pcm.forEach((b) => { out.set(b, at); at += b.length; });
    return new Blob([out], { type: 'audio/wav' });
  }

  window.addEventListener('pagehide', () => { stopListening(); stopSpeaking(); });
  Object.assign(window.Souba, { micButton, stopListening, speak, stopSpeaking, buildWav, _chunks: chunks });
})();
