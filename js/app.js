/* 画面の切り替えと各画面 */
(function () {
  'use strict';
  const S = window.Souba, { h, call, busy, toast, token, fmt } = S;
  const $main = document.getElementById('main'), $top = document.getElementById('top');
  let me = null, draft = { input: '', kind: 'condo', area: '', floor: '', year: '' }, lastResult = null, viewNo = 0;

  const VIS = { private: '非公開', public: '非登録会員にも公開', members: '登録会員に公開', selected: '指定した会員に公開' };
  const CONSENTS = [
    ['notice', '注意書き', '表示する価格や家賃は、公開データから計算した参考値です。不動産鑑定評価・査定ではなく、実際の取引価格とは異なることを理解しました。'],
    ['disclaimer', '免責事項', 'データの誤り・遅れ・サービスの停止や、利用によって生じた損害について、運営者は責任を負わないことに同意します。'],
    ['responsibility', '自己責任', '売買・賃貸・投資などの判断は、必要に応じて専門家に相談したうえで、自分の責任で行います。登録内容と公開範囲も自分で管理します。'],
    ['dispute', '当事者間での解決', '利用者どうし、または取引相手とのトラブルは、当事者間で解決します。']
  ];

  function show(...nodes) {
    S.stopListening(); S.stopSpeaking(); viewNo++;
    $main.replaceChildren(...nodes.flat(9).filter(Boolean)); window.scrollTo(0, 0); $main.focus({ preventScroll: true });
    return viewNo;
  }
  const loading = (t) => show(h('p', { role: 'status' }, t || '読み込んでいます…'));
  /** 読み込み中に別の画面へ移ったら、古い結果で上書きしない */
  async function load(fn, draw) {
    const no = loading();
    try { const d = await fn(); if (no === viewNo) draw(d); } catch (e) {
      if (no !== viewNo) return;
      show(h('div', { class: 'empty' }, h('p', {}, e.message), h('button', { class: 'btn-quiet', type: 'button', onclick: () => load(fn, draw) }, 'もう一度読み込む'), !me && [' ', h('button', { class: 'btn', type: 'button', onclick: () => loginView() }, 'ログイン画面へ')]));
    }
  }

  const TABS = [['search', 'しらべる', searchView], ['listing', '物件', () => listingsView()], ['event', 'イベント', () => eventView()], ['records', '記録', () => recordsView('mine')], ['guide', '使い方', guideView], ['settings', '設定', settingsView]];
  function header(cur) {
    $top.hidden = false;
    const tabs = me ? TABS : [['public', '公開中', () => recordsView('public')], ['guide', '使い方', guideView], ['login', 'ログイン', () => loginView()]];
    $top.replaceChildren(h('div', { class: 'bar' }, h('span', { class: 'brand' }, 'すまいの相場帳'),
      h('nav', { 'aria-label': 'メニュー' }, tabs.map(([k, t, go]) => h('button', { type: 'button', 'aria-current': k === cur ? 'page' : null, onclick: () => { clearUrl(); go(); } }, t)))));
  }
  const clearUrl = () => { if (location.search) history.replaceState(null, '', location.pathname); };
  const shareId = () => new URLSearchParams(location.search).get('r') || '';

  /* ---------- パスワード欄（表示／非表示つき） ---------- */
  function password(id, label, auto) {
    const i = h('input', { type: 'password', id, autocomplete: auto, required: true, maxlength: '100' });
    const b = h('button', { type: 'button', class: 'btn-quiet', 'aria-pressed': 'false', 'aria-controls': id, onclick: () => {
      const on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.textContent = on ? '隠す' : '表示'; b.setAttribute('aria-pressed', String(on));
    } }, '表示');
    return { input: i, el: h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'pair' }, i, b)) };
  }
  const field = (id, label, input, extra) => { input.id = id; return h('div', { class: 'field' }, h('label', { for: id }, label), extra ? h('div', { class: 'pair' }, input, extra) : input); };
  const form = (fn, ...kids) => h('form', { onsubmit: (e) => { e.preventDefault(); fn(e.submitter || e.currentTarget.querySelector('[type=submit]')); } }, kids);

  /* ---------- ログイン・登録 ---------- */
  function gate(...kids) {
    $top.hidden = true;
    show(h('div', { class: 'gate' },
      h('div', { class: 'sign' }, h('div', { class: 'sign-in' }, h('strong', {}, 'すまいの相場帳'), h('span', {}, '住所から、価格と周辺の相場を'))),
      h('div', {}, !S.ready && h('p', { class: 'notice' }, 'サーバーのURLが未設定です。config.js の GAS_URL を設定してください。'), kids,
        h('p', { class: 'row' }, h('button', { class: 'link', type: 'button', onclick: () => { header('guide'); guideView(); } }, '使い方を見る'), h('button', { class: 'link', type: 'button', onclick: () => recordsView('public') }, '公開中の記録を見る')),
        h('p', { class: 'sub' }, 'バージョン ' + S.version))));
  }

  function loginView(email) {
    me = null;
    const mail = h('input', { type: 'email', autocomplete: 'username', required: true, value: email || '', maxlength: '120' });
    const pw = password('pw', 'パスワード', 'current-password');
    const keep = h('input', { type: 'checkbox' });
    gate(h('h1', {}, 'ログイン'), shareId() && h('p', {}, 'ログインすると、共有された記録が開きます。'),
      form((btn) => busy(btn, 'ログイン中…', async () => {
        const r = await call('login', { email: mail.value, password: pw.input.value });
        token.set(r.token, keep.checked); me = r.user; enter();
      }), field('email', 'メールアドレス', mail), pw.el, h('label', { class: 'check' }, keep, 'この端末でログインしたままにする（24時間）'), h('button', { class: 'btn wide', type: 'submit' }, 'ログイン')),
      h('p', { class: 'row' }, h('button', { class: 'link', type: 'button', onclick: registerView }, '会員登録をする'), h('button', { class: 'link', type: 'button', onclick: () => forgotView(mail.value) }, 'パスワードを忘れた')));
  }

  function registerView() {
    const mail = h('input', { type: 'email', autocomplete: 'email', required: true, maxlength: '120' });
    const nick = h('input', { type: 'text', autocomplete: 'nickname', required: true, maxlength: '20' });
    const boxes = CONSENTS.map(([k, t, d]) => { const i = h('input', { type: 'checkbox', name: k }); return { k, i, el: h('label', { class: 'check' }, i, h('span', {}, h('b', {}, t), h('br'), d)) }; });
    const btn = h('button', { class: 'btn wide', type: 'submit', disabled: true }, '同意して登録する');
    const left = h('p', { class: 'sub', 'aria-live': 'polite' });
    const upd = () => { const n = boxes.filter((b) => !b.i.checked).length; btn.disabled = n > 0; left.textContent = n ? `あと${n}項目に同意すると登録できます。` : ''; };
    boxes.forEach((b) => b.i.addEventListener('change', upd)); upd();
    gate(h('h1', {}, '会員登録'), h('p', {}, '仮パスワードをメールで送ります。'),
      form((b) => busy(b, '送信中…', async () => {
        await call('register', { email: mail.value, nickname: nick.value, consents: Object.fromEntries(boxes.map((x) => [x.k, x.i.checked])) });
        sentView(mail.value);
      }), field('email', 'メールアドレス', mail), field('nick', 'ニックネーム（ほかの会員に表示されます）', nick),
      h('div', { class: 'consents', role: 'group', 'aria-label': '同意事項' }, boxes.map((b) => b.el)), left, btn),
      h('button', { class: 'link', type: 'button', onclick: () => loginView() }, 'ログインに戻る'));
  }

  function forgotView(email) {
    const mail = h('input', { type: 'email', autocomplete: 'username', required: true, value: email || '', maxlength: '120' });
    gate(h('h1', {}, 'パスワードの再発行'), h('p', {}, '登録したメールアドレスに、仮パスワードを送ります。'),
      form((b) => busy(b, '送信中…', async () => { await call('forgotPassword', { email: mail.value }); sentView(mail.value); }), field('email', 'メールアドレス', mail), h('button', { class: 'btn wide', type: 'submit' }, '仮パスワードを送る')),
      h('button', { class: 'link', type: 'button', onclick: () => loginView() }, 'ログインに戻る'));
  }

  function sentView(email) {
    gate(h('h1', {}, 'メールを確認してください'), h('p', {}, h('b', {}, email), ' にご案内を送りました。仮パスワードは24時間使えます。'), h('p', { class: 'sub' }, '数分たっても届かないときは、迷惑メールのフォルダも確認してください。'),
      h('button', { class: 'btn wide', type: 'button', onclick: () => loginView(email) }, 'ログインへ進む'));
  }

  function forceChangeView() {
    const a = password('new1', '新しいパスワード', 'new-password'), b = password('new2', 'もう一度入力', 'new-password');
    gate(h('h1', {}, '新しいパスワードを決めてください'), h('p', {}, '仮パスワードのままでは使えません。8文字以上で、英字と数字を両方入れてください。'),
      form((btn) => busy(btn, '変更中…', async () => {
        if (a.input.value !== b.input.value) throw new S.ApiError('INPUT', '2つのパスワードが違います。');
        me = await call('changePassword', { newPassword: a.input.value }); toast('パスワードを変更しました。'); enter();
      }), a.el, b.el, h('button', { class: 'btn wide', type: 'submit' }, 'パスワードを変更する')),
      h('button', { class: 'link', type: 'button', onclick: logout }, 'ログアウト'));
  }

  async function logout() { try { await call('logout'); } catch (e) { /* 期限切れでもログアウト扱い */ } token.clear(); me = null; lastResult = null; draft.input = ''; loginView(); }
  function enter() { if (me.mustChange) forceChangeView(); else if (shareId()) detailView(shareId()); else searchView(); }

  /* ---------- しらべる ---------- */
  function searchView() {
    header('search');
    const input = h('textarea', { rows: '2', maxlength: '3000', placeholder: '例：東京都千代田区丸の内1-9-1' }); input.value = draft.input;
    const nums = h('div', { class: 'grid2' });
    const results = h('div', { 'aria-live': 'polite' });
    const num = (k, label, ph) => { const i = h('input', { type: 'text', inputmode: 'decimal', maxlength: '8', placeholder: ph, value: draft[k], oninput: () => { draft[k] = i.value; } }); return field('n-' + k, label, i); };
    const drawNums = () => nums.replaceChildren(...[
      num('area', (draft.kind === 'condo' ? '専有面積' : '土地面積') + '（㎡）', draft.kind === 'condo' ? '例：70' : '例：120'),
      draft.kind === 'house' && num('floor', '延床面積（㎡）', '例：100'), draft.kind !== 'land' && num('year', '建てられた年（西暦）', '例：2008')].filter(Boolean));
    drawNums();
    const btn = h('button', { class: 'btn', type: 'submit' }, '相場をしらべる');

    const draw = () => {
      if (!lastResult) return;
      const r = lastResult;
      const title = h('input', { type: 'text', maxlength: '60', value: r.result.place.area + 'の' + S.KIND[r.result.spec.kind] });
      const saveRow = h('section', { class: 'panel block' }, h('h2', {}, '記録に保存する'), h('p', { class: 'sub' }, '保存した記録は非公開です。公開範囲はあとから変えられます。'),
        form((b) => busy(b, '保存中…', async () => { const s = await call('saveProperty', { resultId: r.resultId, title: title.value }); toast('保存しました。'); lastResult = null; detailView(s.recordId); }),
          field('save-title', '名前', title, S.micButton(title)), h('button', { class: 'btn', type: 'submit' }, '保存する')));
      results.replaceChildren(S.renderResult(r.result, { own: true, canSpeak: true, ids: () => ({ resultId: r.resultId }), onMove: (c) => { input.value = draft.input = c; run(btn); } }), saveRow);
    };
    const run = (b) => { S.stopListening(); return busy(b, '調べています…', async () => {
      draft.input = input.value;
      if (!draft.input.trim()) { input.focus(); throw new S.ApiError('INPUT', '住所か、Googleマップの位置情報を入力してください。'); }
      S.stopSpeaking(); lastResult = null;
      results.replaceChildren(h('p', { role: 'status' }, '国の公開データを集めています。初めての市区町村は、30秒ほどかかることがあります。'));
      const no = viewNo;
      try { lastResult = await call('search', { ...draft }); } catch (e) { results.replaceChildren(); throw e; }
      if (no !== viewNo) return;
      draw(); results.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }); };
    show(h('h1', {}, '住所か地図の位置から、相場をしらべる'),
      h('div', { class: 'panel' }, form(run,
        field('addr', '住所、またはGoogleマップからコピーした位置・リンク', input, S.micButton(input)),
        S.segment('物件の種類', Object.entries(S.KIND), draft.kind, (v) => { draft.kind = v; drawNums(); }), nums,
        h('p', { class: 'sub' }, '面積と年は、空欄でもしらべられます。入れると条件の近い取引から計算します。'), btn)), results);
    draw();
  }

  /* ---------- イベント ---------- */
  function eventForm(init, submitLabel, onSubmit) {
    const ev = Object.assign({ title: '', date: '', startTime: '', endTime: '', place: '', memo: '' }, init);
    const mk = (k, type, max) => h('input', { type, value: ev[k], maxlength: max || null });
    const f = { title: mk('title', 'text', '80'), date: mk('date', 'date'), startTime: mk('startTime', 'time'), endTime: mk('endTime', 'time'), place: mk('place', 'text', '120'), memo: h('textarea', { rows: '4', maxlength: '1000' }) };
    f.memo.value = ev.memo; f.title.required = true;
    const el = form((b) => { S.stopListening(); onSubmit(b, Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value]))); },
      field('ev-title', 'イベント名', f.title, S.micButton(f.title)), h('div', { class: 'grid2' }, field('ev-date', '日付', f.date), field('ev-start', '開始', f.startTime), field('ev-end', '終了', f.endTime)),
      field('ev-place', '場所', f.place, S.micButton(f.place)), field('ev-memo', 'メモ', f.memo, S.micButton(f.memo)), h('button', { class: 'btn', type: 'submit' }, submitLabel));
    return { el, fill: (d) => Object.keys(f).forEach((k) => { if (d[k]) f[k].value = d[k]; f[k].classList.toggle('hearing', (d.unsure || []).includes(k)); }) };
  }

  function eventView() {
    header('event');
    let photo = null;
    const prev = h('div'), msg = h('p', { class: 'sub', 'aria-live': 'polite' });
    const keep = h('input', { type: 'checkbox', checked: true });
    const read = h('button', { class: 'btn', type: 'button', disabled: true, onclick: (e) => busy(e.currentTarget, '読み取っています…', async () => {
      const d = await call('extractEvent', { image: { mime: photo.mime, data: photo.data }, ...S.aiOptions() });
      ef.fill(d); msg.textContent = '下の欄に入れました。' + (d.unsure.length ? '色の付いた欄は、読み取りに自信がないところです。' : '') + '写真と見比べてから保存してください。';
    }) }, 'AIで読み取る');
    const choose = async (e) => { const file = e.target.files[0]; e.target.value = ''; if (!file) return; try { photo = await S.shrinkImage(file); prev.replaceChildren(h('img', { class: 'photo', src: photo.preview, alt: '選んだ写真' }), h('label', { class: 'check' }, keep, '写真もいっしょに保存する')); read.disabled = false; msg.textContent = ''; } catch (x) { toast(x.message, true); } };
    const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: choose }), lib = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: choose });
    const ef = eventForm({}, 'イベントを保存する', (b, ev) => busy(b, '保存中…', async () => {
      const r = await call('saveEvent', { event: ev, image: photo && keep.checked ? { mime: photo.mime, data: photo.data } : null }); toast('保存しました。公開範囲は非公開です。'); detailView(r.recordId);
    }));
    show(h('h1', {}, 'イベントを登録する'), h('p', {}, '内見会のチラシや地域の催しの掲示を写真に撮ると、日時や場所を読み取って入力します。'),
      h('section', { class: 'panel' }, h('h2', {}, '写真から読み取る'), h('div', { class: 'row field' }, h('button', { class: 'btn-quiet', type: 'button', onclick: () => cam.click() }, '写真を撮る'), h('button', { class: 'btn-quiet', type: 'button', onclick: () => lib.click() }, '写真を選ぶ'), cam, lib), prev, S.aiSettings(), read, msg),
      h('section', { class: 'panel' }, h('h2', {}, 'イベントの内容'), ef.el));
  }

  /* ---------- 気になる物件 ---------- */
  const STATUS = ['検討中', '問い合わせ済み', '内見予定', '内見済み', '見送り', '決定'], DEALS = [['rent', '賃貸'], ['buy', '売買']];
  const link = (u) => (/^https?:\/\//.test(u || '') ? u : '');

  function listingForm(init, note, submitLabel, onSubmit) {
    const v = Object.assign({ name: '', deal: 'buy', kind: 'condo', price: '', url: '', address: '', layout: '', size: '', station: '', status: STATUS[0] }, init);
    const mk = (k, max, ph, more) => h('input', { type: 'text', value: v[k], maxlength: max, placeholder: ph, ...more });
    const f = { name: mk('name', '60', '例：東有馬4丁目 新築戸建'), price: mk('price', '40', '例：5,880万円、家賃12万円'), url: mk('url', '1200', 'https://…', { inputmode: 'url', autocapitalize: 'none' }),
      address: mk('address', '120', '例：川崎市宮前区東有馬4丁目'), layout: mk('layout', '20', '例：3LDK'), size: mk('size', '20', '例：94㎡'), station: mk('station', '60', '例：鷺沼駅 バス12分') };
    f.name.required = true;
    const status = h('select', {}, STATUS.map((s) => h('option', { value: s, selected: s === v.status }, s)));
    const memo = h('textarea', { rows: '3', maxlength: '1000', placeholder: '例：日当たりがよさそう。土曜に内見したい' }); memo.value = note || '';
    return form((b) => { S.stopListening(); onSubmit(b, { ...Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value])), deal: v.deal, kind: v.kind, status: status.value }, memo.value); },
      field('l-name', '物件名', f.name, S.micButton(f.name)), field('l-price', '価格・家賃', f.price, S.micButton(f.price)), field('l-url', '物件ページのURL', f.url),
      S.segment('借りる・買う', DEALS, v.deal, (x) => { v.deal = x; }), S.segment('種類', Object.entries(S.KIND), v.kind, (x) => { v.kind = x; }),
      field('l-address', '所在地', f.address, S.micButton(f.address)), h('div', { class: 'grid2' }, field('l-layout', '間取り', f.layout), field('l-size', '広さ', f.size), field('l-status', '進み具合', status)),
      field('l-station', '最寄り駅', f.station, S.micButton(f.station)), field('l-memo', 'メモ（公開した相手にも表示されます）', memo, S.micButton(memo)),
      h('button', { class: 'btn', type: 'submit' }, submitLabel));
  }

  /** 物件ページの文章や画像を貼ると、AIが項目を読み取る。1件なら入力欄へ、複数なら選んでまとめて登録 */
  function autoFill(init, fill) {
    let photo = null;
    const url = h('input', { type: 'text', inputmode: 'url', autocapitalize: 'none', maxlength: '1200', placeholder: 'https://…' });
    const text = h('textarea', { rows: '4', maxlength: '20000', placeholder: '物件ページを開き、Ctrl+A → Ctrl+C でコピーして、ここに Ctrl+V で貼り付けます。画面の画像も貼り付けられます' });
    const prev = h('div'), out = h('div', { 'aria-live': 'polite' });
    const setPhoto = async (file) => { try { photo = await S.shrinkImage(file); prev.replaceChildren(h('img', { class: 'photo', style: { 'max-height': '12rem' }, src: photo.preview, alt: '読み取る画像' }), h('button', { class: 'link', type: 'button', onclick: () => { photo = null; prev.replaceChildren(); } }, '画像を外す')); } catch (e) { toast(e.message, true); } };
    text.addEventListener('paste', (e) => { const f = [...e.clipboardData.files].find((x) => /^image\//.test(x.type)); if (f && !e.clipboardData.getData('text/plain')) { e.preventDefault(); setPhoto(f); } });
    const lib = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setPhoto(f); } });
    const DEAL = Object.fromEntries(DEALS);

    const choose = async (items) => {
      const have = new Set((await call('exportListings')).flatMap((r) => S.dupKeys(r.data)));
      const rows = items.map((x) => { const dup = S.dupKeys(x.listing).some((k) => have.has(k)); return { x, dup, box: h('input', { type: 'checkbox', checked: !dup, 'aria-label': x.listing.name + 'を登録する', onchange: () => upd() }) }; });
      const go = h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, '登録中…', async () => { const r = await call('importListings', { items: rows.filter((r) => r.box.checked).map((r) => ({ listing: r.x.listing, note: r.x.note })) }); toast(`${r.created}件を登録しました。公開範囲は非公開です。`); listingsView(); }) });
      const upd = () => { const n = rows.filter((r) => r.box.checked).length; go.disabled = !n; go.textContent = n ? `${n}件を登録する` : '登録する物件を選んでください'; };
      upd();
      const cell = (r, k) => h('td', { class: r.x.unsure.includes(k) ? 'hearing' : null }, r.x.listing[k] || '―');
      out.replaceChildren(h('h3', {}, `${items.length}件を読み取りました`), h('p', { class: 'sub' }, '登録する物件を選んでください。色の付いたところは、もとのページと見比べてください。登録したあとでも直せます。'),
        h('div', { class: 'scroll plan', tabindex: '0' }, h('table', {}, h('thead', {}, h('tr', {}, ['登録', '物件名', '価格・家賃', '区分', '間取り', '広さ', '所在地', '最寄り駅'].map((t) => h('th', {}, t)))),
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.box, r.dup && ' 登録済み'), cell(r, 'name'), cell(r, 'price'), h('td', {}, DEAL[r.x.listing.deal] + '・' + S.KIND[r.x.listing.kind]), cell(r, 'layout'), cell(r, 'size'), cell(r, 'address'), cell(r, 'station')))))), go);
    };

    const read = h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, '読み取っています…', async () => {
      out.replaceChildren();
      const t = text.value.trim(), u = (url.value.match(/https?:\/\/[^\s<>"'「」、。]+/) || [''])[0];
      if (!photo && !t) { text.focus(); throw new S.ApiError('INPUT', '物件ページの文章か、画面の画像を貼り付けてください。URLだけでは読み取れません。'); }
      const { items } = await call('extractListings', { text: photo ? '' : t, image: photo && { mime: photo.mime, data: photo.data }, ...S.aiOptions() });
      if (items.length > 1) { await choose(items); return; }
      const { listing: v, note, unsure } = items[0];
      if (u) v.url = u;
      if (!v.address && init.address) v.address = init.address;
      fill(v, note, unsure);
      out.replaceChildren(h('p', { role: 'status' }, h('b', {}, '下の欄に入力しました。'), 'もとのページと見比べて、よければ「登録する」を押してください。' + (unsure.length ? '色の付いた欄は、特に確かめてください。' : '')));
    }) }, '読み取って入力する');
    return h('div', { class: 'auto' }, h('h3', {}, '自動で入力する'), field('af-url', '物件ページのURL', url), field('af-text', '物件ページの文章、または画面の画像', text),
      h('div', { class: 'row field' }, read, h('button', { class: 'btn-quiet', type: 'button', onclick: () => lib.click() }, '画像・チラシの写真を選ぶ'), lib), prev, out,
      h('p', { class: 'sub' }, '貼り付けた内容は、読み取りのためGoogleのGeminiに送ります。手で入力するときは、下の欄に書いてください。'));
  }

  function listingsView(init) {
    header('listing');
    load(() => call('listRecords', { scope: 'mine', kind: 'listing' }), (list) => {
      const formBox = h('div');
      const drawForm = (v, note) => formBox.replaceChildren(listingForm(v, note, '登録する', (b, x, memo) => busy(b, '登録中…', async () => { const r = await call('saveListing', { listing: x, note: memo }); toast('登録しました。公開範囲は非公開です。'); detailView(r.recordId); })));
      drawForm(init, '');
      const box = h('details', { class: 'panel', open: !!init || !list.length }, h('summary', {}, '気になる物件を登録する'), h('p', { class: 'sub' }, '物件名だけでも登録できます。登録したときは非公開で、次の画面で公開範囲を選べます。'),
        autoFill(init || {}, (v, note, unsure) => { drawForm(v, note); unsure.forEach((k) => { const i = document.getElementById('l-' + k); if (i) i.classList.add('hearing'); }); formBox.scrollIntoView({ block: 'start' }); }), formBox);
      show(h('h1', {}, '気になる物件'), box, list.length ? h('ul', { class: 'list' }, list.map((r) => recordItem(r, 'mine'))) : '', h('div', { style: { 'margin-top': '1.5rem' } }, S.sheetPanel(() => listingsView())));
      if (init) document.getElementById('af-url').focus();
    });
  }

  /** 内容の表示を、その場で編集欄に切り替える */
  function editSwap(section, title, formEl, focusId) {
    const panel = h('section', { class: 'panel' }, h('h2', {}, title), formEl, h('button', { class: 'link', type: 'button', onclick: () => { S.stopListening(); panel.replaceWith(section); } }, '編集をやめる'));
    section.replaceWith(panel); panel.scrollIntoView({ block: 'start' });
    const f = document.getElementById(focusId); if (f) f.focus({ preventScroll: true });
  }

  function listingDetail(r) {
    const d = r.data, u = link(d.url);
    const rows = [['進み具合', d.status], [d.deal === 'rent' ? '家賃' : '価格', d.price], ['種類', (d.deal === 'rent' ? '賃貸' : '売買') + '・' + S.KIND[d.kind]], ['所在地', d.address], ['間取り', d.layout], ['広さ', d.size], ['最寄り駅', d.station], ['メモ', r.note && withLinks(r.note)]].filter((x) => x[1]);
    if (r.own) { // 進み具合だけは、編集を開かずにその場で変えられる
      const st = h('select', { 'aria-label': '進み具合', onchange: async () => { const old = d.status; st.disabled = true; try { await call('updateRecord', { recordId: r.recordId, listing: { ...d, status: st.value } }); d.status = st.value; toast('進み具合を「' + st.value + '」にしました。'); } catch (e) { st.value = old; toast(e.message, true); } finally { st.disabled = false; } } }, STATUS.map((s) => h('option', { value: s, selected: s === d.status }, s)));
      rows[0][1] = st;
      if (!u) rows.splice(-1 * (r.note ? 1 : 0) || rows.length, 0, ['URL', '未入力（「編集する」から追加できます）']);
    }
    const edit = (focusId) => editSwap(section, '物件の情報を編集する', listingForm(d, r.note, '変更を保存する', (b, v, note) => busy(b, '保存中…', async () => { await call('updateRecord', { recordId: r.recordId, listing: v, note }); toast('保存しました。'); detailView(r.recordId); })), focusId);
    const section = h('section', { class: 'panel' }, h('dl', { class: 'facts' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      r.own && h('div', { class: 'field' }, h('button', { class: 'btn', type: 'button', onclick: () => edit(u ? 'l-name' : 'l-url') }, '編集する')),
      h('div', { class: 'row' }, u && h('a', { class: r.own ? 'btn-quiet' : 'btn', href: u, target: '_blank', rel: 'noopener noreferrer' }, '物件ページを開く'),
        d.address && h('a', { class: 'btn-quiet', href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(d.address), target: '_blank', rel: 'noopener' }, 'Googleマップで見る'),
        me && d.address && h('button', { class: 'btn-quiet', type: 'button', onclick: () => { draft = { input: d.address, kind: d.kind, area: '', floor: '', year: '' }; lastResult = null; clearUrl(); searchView(); } }, 'この場所の相場をしらべる')),
      u && h('p', { class: 'sub', style: { 'margin-top': '.8rem' } }, `リンク先：${new URL(u).hostname}　登録した人が入力した内容です。最新の状況はリンク先で確かめてください。`));
    return section;
  }

  /* ---------- 記録 ---------- */
  const KIND_LABEL = { event: 'イベント', property: '相場', listing: '物件' };
  const recordItem = (r, scope) => h('li', {}, h('button', { class: 'item', type: 'button', onclick: () => detailView(r.recordId) },
    h('span', {}, h('b', {}, r.title), h('span', { class: 'sub' }, KIND_LABEL[r.kind] + '　' + r.summary + (scope === 'mine' ? '' : `　${r.owner}さん`))),
    r.visibility && h('span', { class: 'tag' + (r.visibility === 'private' ? '' : ' open') }, VIS[r.visibility])));
  const SCOPES = [['mine', '自分の記録'], ['shared', '自分あて'], ['members', '会員に公開'], ['public', '全体に公開'], ['finds', 'さがした物件'], ['files', 'Driveのファイル']];
  function recordsView(scope) {
    header(me ? 'records' : 'public');
    const pickScope = me && S.segment('表示する記録', SCOPES, scope, (v) => recordsView(v));
    const head = [h('h1', {}, me ? '記録' : '公開中の記録'), pickScope];
    if (scope === 'finds') { load(() => call('listFinds'), (list) => show(head, findsList(list))); return; }
    if (scope === 'files') { load(() => call('listFiles'), (list) => show(head, filesList(list))); return; }
    const empty = { mine: 'まだ記録がありません。「しらべる」「物件」「イベント」から保存できます。', shared: 'あなたを指定して公開された記録は、まだありません。', members: '会員に公開された記録は、まだありません。', public: '全体に公開された記録は、まだありません。' }[scope];
    load(() => call('listRecords', { scope }), (list) => show(head, list.length ? h('ul', { class: 'list' }, list.map((r) => recordItem(r, scope))) : h('div', { class: 'empty' }, empty)));
  }

  /** メモの中のURLを押せるようにする */
  const withLinks = (t) => t.split(/(https?:\/\/[^\s、。「」<>"]+)/).map((x, i) => (i % 2 ? h('a', { href: x, target: '_blank', rel: 'noopener' }, x) : x));

  function findsList(list) {
    if (!list.length) return h('div', { class: 'empty' }, '「しらべる」の結果で「賃貸を探す」か「販売中を探す」を押し、「この結果を記録する」を選ぶと、ここに並びます。');
    return [h('p', { class: 'sub' }, 'あなただけが見られます。Google検索の決まりにより、共有はできず、2年たつと自動で消えます。家族に見せたい物件や、リンクを残したい物件は「気になる物件」に登録してください。金額や募集の状況は、記録した日のものです。'), list.map((f) => {
      const memo = h('div'), drawMemo = () => memo.replaceChildren(...(f.note ? [h('p', { class: 'find-note' }, h('b', {}, 'メモ　'), withLinks(f.note))] : []));
      drawMemo();
      const note = h('textarea', { rows: '3', maxlength: '1000', placeholder: '例：1件目を内見したい。物件ページのURL' }); note.value = f.note;
      const links = S.listingLinks(f.code).filter((x) => (f.deal === 'rent' ? x.kind === 'rent' : x.kind === f.kind));
      return h('section', { class: 'panel' }, h('h2', {}, f.area + 'の' + (f.deal === 'rent' ? '賃貸' : '販売中の' + S.KIND[f.kind])), h('p', { class: 'sub' }, fmt.date(f.createdAt) + 'に記録'), h('p', { class: 'talk' }, f.text), memo,
        h('details', {}, h('summary', {}, f.note ? 'メモを直す' : 'メモを書く'), form((b) => { S.stopListening(); busy(b, '保存中…', async () => { await call('updateFind', { findId: f.findId, note: note.value }); f.note = note.value.trim(); drawMemo(); toast('メモを保存しました。'); }); }, field('fn-' + f.findId, 'メモ', note, S.micButton(note)), h('button', { class: 'btn-quiet', type: 'submit' }, 'メモを保存する'))),
        h('p', {}, `${f.city}の今の募集を見る`), h('div', { class: 'row field' }, links.map((x) => x.sites.map(([n, u]) => h('a', { class: 'btn-quiet', href: u, target: '_blank', rel: 'noopener' }, links.length > 1 ? `${x.label}（${n}）` : n))),
          h('button', { class: 'btn-quiet', type: 'button', onclick: () => listingsView({ address: f.area, deal: f.deal, kind: f.kind }) }, '気になる物件を登録する'),
          h('button', { class: 'btn-quiet', type: 'button', onclick: () => { draft = { input: f.area, kind: f.kind, area: '', floor: '', year: '' }; lastResult = null; searchView(); } }, 'この町をもう一度しらべる'),
          h('button', { class: 'btn-quiet danger', type: 'button', onclick: (e) => { if (confirm('この記録を削除しますか？')) busy(e.currentTarget, '削除中…', async () => { await call('deleteFind', { findId: f.findId }); toast('削除しました。'); recordsView('finds'); }); } }, '削除')));
    })];
  }

  function filesList(list) {
    if (!list.length) return h('div', { class: 'empty' }, '相場の画面で「レポートを保存」や「音声をDriveに保存」を押すと、ここに並びます。');
    return [h('p', { class: 'sub' }, '保存したファイルは、あなただけがここから取り出せます。'), h('ul', { class: 'list' }, list.map((f) => h('li', { class: 'item' }, h('span', {}, h('b', {}, f.name), h('span', { class: 'sub' }, `${fmt.date(f.createdAt)}　${Math.max(1, Math.round(f.size / 1024)).toLocaleString()}KB`)),
      h('span', { class: 'row' }, h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => busy(e.currentTarget, '取得中…', async () => { const d = await call('getFile', { fileId: f.fileId }); S.download(new Blob([S.b64ToBytes(d.data)], { type: d.mime }), d.name); }) }, 'ダウンロード'),
        h('button', { class: 'btn-quiet danger', type: 'button', onclick: (e) => { if (confirm(`「${f.name}」を削除しますか？`)) busy(e.currentTarget, '削除中…', async () => { await call('deleteFile', { fileId: f.fileId }); recordsView('files'); }); } }, '削除')))))];
  }

  function detailView(id) {
    header(me ? 'records' : 'public');
    load(() => call('getRecord', { recordId: id }), (r) => {
      const url = location.origin + location.pathname + '?r=' + encodeURIComponent(r.recordId);
      if (!r.own) history.replaceState(null, '', url); else clearUrl();
      const body = r.kind === 'event' ? eventDetail(r) : r.kind === 'listing' ? listingDetail(r) : S.renderResult(r.data, { own: r.own, canSpeak: !!me, ids: () => ({ recordId: r.recordId }) });
      show(h('h1', {}, r.title), h('p', { class: 'sub' }, `${r.own ? 'あなたの記録' : r.owner + 'さんの記録'}　${fmt.date(r.updatedAt)}更新`), r.own && sharePanel(r, url), body, r.own ? editPanel(r) : r.note && r.kind !== 'listing' && h('section', { class: 'block' }, h('h2', {}, 'メモ'), h('p', { class: 'talk' }, r.note)),
        !me && h('p', {}, h('button', { class: 'btn', type: 'button', onclick: () => loginView() }, 'ログイン・会員登録')));
    });
  }

  function eventDetail(r) {
    const d = r.data, box = h('div');
    if (r.hasPhoto) call('getPhoto', { recordId: r.recordId }).then((p) => box.replaceChildren(h('img', { class: 'photo', src: `data:${p.mime};base64,${p.data}`, alt: 'イベントの写真' }))).catch((e) => box.replaceChildren(h('p', { class: 'sub' }, e.message)));
    const when = d.date && new Date(d.date + 'T00:00:00').toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    const rows = [['日時', [when, [d.startTime, d.endTime].filter(Boolean).join('〜')].filter(Boolean).join(' ')], ['場所', d.place], ['メモ', d.memo]].filter((x) => x[1]);
    const section = h('section', { class: 'panel' }, box, h('dl', { class: 'facts' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      r.own && h('button', { class: 'btn', type: 'button', onclick: () => editSwap(section, 'イベントの内容を編集する', eventForm(d, '変更を保存する', (b, ev) => busy(b, '保存中…', async () => { await call('updateRecord', { recordId: r.recordId, event: ev }); toast('保存しました。'); detailView(r.recordId); })).el, 'ev-title') }, '編集する'));
    return section;
  }

  /* 公開範囲と共有 */
  function sharePanel(r, url) {
    const members = h('div'), linkMsg = h('p', { class: 'sub', 'aria-live': 'polite' });
    let vis = r.visibility;
    const note = () => { linkMsg.textContent = { private: '今は非公開です。リンクを送っても、相手は開けません。', selected: '上で「公開中」にした会員だけが、ログインして開けます。', members: '登録会員が、ログインして開けます。', public: 'リンクを知っている人はだれでも開けます。「公開中の記録」にも並びます。' }[vis]; };
    const detail = h('input', { type: 'checkbox', checked: r.showDetail, onchange: async () => { const v = detail.checked; try { await call('updateRecord', { recordId: r.recordId, showDetail: v }); toast(v ? '番地と正確な位置も見せます。' : '町名までの表示にしました。'); } catch (e) { detail.checked = !v; toast(e.message, true); } } });
    const seg = S.segment('公開範囲', Object.entries(VIS).map(([k, t]) => [k, t, { private: '自分だけ', public: 'ログインなしで見られる', members: '会員なら見られる', selected: '家族・友人などを選ぶ' }[k]]), vis, async (v) => {
      const old = vis;
      try { await call('updateRecord', { recordId: r.recordId, visibility: v }); vis = v; note(); drawMembers(); toast('公開範囲を「' + VIS[v] + '」にしました。'); } catch (e) { toast(e.message, true); seg.querySelectorAll('input').forEach((i) => { i.checked = i.value === old; }); }
    });
    async function drawMembers() {
      if (vis !== 'selected') { members.replaceChildren(); return; }
      members.replaceChildren(h('p', { class: 'sub' }, '会員を読み込んでいます…'));
      let list;
      try { list = await call('listMembers', { recordId: r.recordId }); } catch (e) { members.replaceChildren(h('p', { class: 'sub' }, e.message)); return; }
      if (vis !== 'selected') return;
      const ul = h('ul', { class: 'members' }), find = h('input', { type: 'search', placeholder: 'ニックネームで絞り込む', 'aria-label': 'ニックネームで絞り込む' });
      const row = (m) => {
        const b = h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(m.shared), 'aria-label': m.nickname + 'さんに公開', onclick: () => busy(b, null, async () => { const x = await call('setShare', { recordId: r.recordId, code: m.code, on: !m.shared }); m.shared = x.shared; b.setAttribute('aria-checked', String(m.shared)); b.textContent = m.shared ? '公開中' : '公開しない'; }) }, m.shared ? '公開中' : '公開しない');
        return h('li', {}, h('span', {}, m.nickname), b);
      };
      const draw = () => { const q = find.value.trim(); const hit = list.filter((m) => m.nickname.includes(q)); ul.replaceChildren(...(hit.length ? hit.map(row) : [h('li', {}, list.length ? '当てはまる会員がいません。' : 'ほかの会員がまだいません。')])); };
      find.addEventListener('input', draw); draw();
      const code = h('input', { type: 'text', maxlength: '8', autocapitalize: 'none' });
      members.replaceChildren(find, ul, h('details', {}, h('summary', {}, '一覧にいない人を会員コードで追加する'), form((b) => busy(b, null, async () => {
        const m = await call('setShare', { recordId: r.recordId, code: code.value, on: true }); const old = list.find((x) => x.code === m.code); if (old) old.shared = true; else list.unshift(m); code.value = ''; draw(); toast(m.nickname + 'さんに公開しました。');
      }), field('m-code', '会員コード（相手の「設定」に表示されています）', code), h('button', { class: 'btn-quiet', type: 'submit' }, '追加する'))));
    }
    note(); drawMembers();
    const text = [r.title + (r.kind === 'listing' && r.data.price ? '　' + r.data.price : ''), url].join('\n');
    return h('section', { class: 'panel noprint' }, h('h2', {}, '公開範囲と共有'), seg, members, r.kind === 'property' && h('label', { class: 'check' }, detail, 'ほかの人にも番地と正確な位置を見せる（外しておくと町名までの表示）'), linkMsg,
      h('div', { class: 'row' }, h('a', { class: 'btn', href: 'https://line.me/R/msg/text/?' + encodeURIComponent(text), target: '_blank', rel: 'noopener' }, 'LINEで送る'), h('button', { class: 'btn-quiet', type: 'button', onclick: () => S.copy(url, 'リンクをコピーしました。') }, 'リンクをコピー'),
        navigator.share && h('button', { class: 'btn-quiet', type: 'button', onclick: () => navigator.share({ title: r.title, url }).catch(() => {}) }, 'ほかのアプリで送る')));
  }

  function editPanel(r) {
    const del = h('button', { class: 'btn-quiet danger', type: 'button', onclick: (e) => { if (confirm('この記録と、いっしょに保存したファイルを削除します。よろしいですか？')) busy(e.currentTarget, '削除中…', async () => { await call('deleteRecord', { recordId: r.recordId }); toast('削除しました。'); if (r.kind === 'listing') listingsView(); else recordsView('mine'); }); } }, r.kind === 'listing' ? 'この物件を削除' : r.kind === 'event' ? 'このイベントを削除' : 'この記録を削除');
    if (r.kind !== 'property') return h('p', { class: 'noprint' }, del);
    const t = h('input', { type: 'text', maxlength: '60', value: r.title, required: true }), n = h('textarea', { rows: '4', maxlength: '1000' }); n.value = r.note;
    return h('section', { class: 'panel noprint' }, h('h2', {}, '名前とメモ'), h('p', { class: 'sub' }, 'メモは、公開した相手にも表示されます。'), form((b) => { S.stopListening(); busy(b, '保存中…', async () => { await call('updateRecord', { recordId: r.recordId, title: t.value, note: n.value }); toast('保存しました。'); }); }, field('r-title', '名前', t, S.micButton(t)), field('r-note', 'メモ', n, S.micButton(n)), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, '変更を保存する'), del)));
  }

  /* ---------- 設定 ---------- */
  function settingsView() {
    header('settings');
    const nick = h('input', { type: 'text', maxlength: '20', value: me.nickname, required: true }), listed = h('input', { type: 'checkbox', checked: me.listed });
    const cur = password('cur', '今のパスワード', 'current-password'), a = password('new1', '新しいパスワード（8文字以上・英字と数字）', 'new-password'), b2 = password('new2', '新しいパスワードをもう一度', 'new-password'), dp = password('del', 'パスワード', 'current-password');
    show(h('h1', {}, '設定'),
      h('section', { class: 'panel' }, h('h2', {}, 'プロフィール'), form((b) => busy(b, '保存中…', async () => { me = await call('updateProfile', { nickname: nick.value, listed: listed.checked }); toast('保存しました。'); }), field('nick', 'ニックネーム', nick), h('label', { class: 'check' }, listed, 'ほかの会員が公開相手を選ぶ一覧に、ニックネームを表示する'), h('button', { class: 'btn', type: 'submit' }, '保存する')),
        h('p', { style: { 'margin-top': '1rem' } }, '会員コード：', h('b', {}, me.memberCode), ' ', h('button', { class: 'link', type: 'button', onclick: () => S.copy(me.memberCode, '会員コードをコピーしました。') }, 'コピー'))),
      h('section', { class: 'panel' }, h('h2', {}, 'AIの設定'), S.aiSettings()),
      h('section', { class: 'panel' }, h('h2', {}, 'パスワードの変更'), form((b) => busy(b, '変更中…', async () => {
        if (a.input.value !== b2.input.value) throw new S.ApiError('INPUT', '新しいパスワードが2つで違います。');
        me = await call('changePassword', { currentPassword: cur.input.value, newPassword: a.input.value }); [cur, a, b2].forEach((x) => { x.input.value = ''; }); toast('パスワードを変更しました。ほかの端末はログアウトしました。');
      }), cur.el, a.el, b2.el, h('button', { class: 'btn', type: 'submit' }, 'パスワードを変更する'))),
      h('section', { class: 'panel' }, h('button', { class: 'btn-quiet', type: 'button', onclick: logout }, 'ログアウト'), h('details', {}, h('summary', {}, '退会する'), h('p', {}, '記録・さがした物件・写真・Driveに保存したファイルもすべて削除します。元に戻せません。'), form((b) => { if (confirm('退会して、すべての記録を削除しますか？')) busy(b, '処理中…', async () => { await call('deleteAccount', { password: dp.input.value }); token.clear(); toast('退会しました。'); loginView(); }); }, dp.el, h('button', { class: 'btn-quiet danger', type: 'submit' }, '退会する')))),
      h('p', { class: 'sub' }, 'バージョン ' + S.version));
  }

  /* ---------- 使い方 ---------- */
  function guideView() {
    header('guide');
    const li = (...x) => h('li', {}, ...x);
    show(h('div', { class: 'guide' }, h('h1', {}, '使い方'),
      h('section', {}, h('h2', {}, '場所の入れ方'), h('p', {}, '次のどれでも、そのまま貼り付けて使えます。'), h('ul', {},
        li(h('b', {}, '住所'), '：東京都千代田区丸の内1-9-1（都道府県から番地まで入れると正確です）'), li(h('b', {}, '緯度と経度'), '：35.681236, 139.767125（パソコンのGoogleマップで地点を右クリックし、数字を押すとコピーできます。スマートフォンでは地点を長押しします）'), li(h('b', {}, '共有リンク'), '：https://maps.app.goo.gl/… （Googleマップの「共有」からコピーします。文章ごと貼っても大丈夫です）')),
        h('p', {}, 'ピンの位置がずれていたら、地図の正しい場所を押して「この地点で調べ直す」を選んでください。')),
      h('section', {}, h('h2', {}, '結果の見方'), h('ul', {}, li('推定価格は、国が公開している実際の取引から、条件の近いものを選んで計算しています。AIの予想ではありません。'), li('「参考度 低め」は、近い条件の取引が少ないという意味です。金額は大まかに見てください。'), li('ものさしの点は1件ずつの取引です。点を押すと、広さや築年が出ます。'), li('賃貸の数字は2023年の国の調査です。今の募集家賃とは差があります。'))),
      h('section', {}, h('h2', {}, '募集中の物件を見る'), h('ul', {}, li('結果の「募集中の物件」で、SUUMOやYahoo!不動産のボタンを押すと、その市区町村の賃貸・販売中の一覧が開きます。'), li('「賃貸を探す」「販売中を探す」を押すと、AIがGoogle検索で見つけた物件を画面に並べます。番号を押すと、もとのページが開きます。'), li('「この結果を記録する」を押すと、「記録」の「さがした物件」に残ります。見られるのは自分だけで、残るのは文章だけです。物件のページは、URLをメモに貼っておくと後から開けます。'), li('募集が終わっていることもあります。問い合わせや契約は、必ずリンク先の不動産会社に確かめてください。'))),
      h('section', {}, h('h2', {}, '気になる物件を家族や友人と共有する'), h('ul', {}, li('物件ページを開いてURLをコピーし、「物件」の「自動で入力する」に貼ります。次にページの文章を全部コピーして貼り、「読み取って入力する」を押すと、価格や間取りが入ります。'), li('スマートフォンでは、画面を撮った画像（スクリーンショット）を選ぶのが簡単です。紙のチラシの写真も読み取れます。手で入力してもかまいません。'), li('登録した画面の「公開範囲と共有」で、見せたい人を選び、「LINEで送る」を押します。'), li('「指定した会員に公開」にすると、選んだ会員だけが、ログインして見られます。会員登録をしていない家族に見せるときは「非登録会員にも公開」にします。この場合、ほかの人にも見えます。'), li('登録した内容は、物件を開いて「編集する」を押すと直せます。URLもあとから追加できます。'), li('「進み具合」を変えておくと、相手にも今の状況が伝わります。'))),
      h('section', {}, h('h2', {}, 'Excel・スプレッドシートとやり取りする'), h('ul', {}, li('「物件」の「まとめて書き出す・取り込む」を開きます。URLもいっしょに書き出せます。'), li('たくさん登録するときは、先に「Excelに書き出す」で表を作り、物件名とURLなどを書き足してから「Excel・CSVを選ぶ」で取り込みます。'), li('スプレッドシートでは「スプレッドシート用にコピー」を押してA1に貼り付けます。戻すときは、見出しごとコピーして貼り付けます。'), li('管理番号のある行は書き換え、ない行は新しい登録になります。取り込みで物件が消えることはありません。'), li('AIが探した結果の文章は、Googleの決まりでまとめて書き出せません。書き出せるのは、自分で登録した物件と、自分で書いたメモです。'))),
      h('section', {}, h('h2', {}, '音声入力のコツ'), h('ul', {}, li('「声で入力」を押して話し、終わったら「止める」を押します。途中で考えて黙っても、止めるまで聞き続けます。'), li('初めて使うときは、マイクの使用を許可してください。'), li('住所は「東京都、千代田区、丸の内、一の九の一」のように区切って話すと、聞き取りやすくなります。'), li('ChromeかSafariで使えます。音声はブラウザの提供元で文字に変換されます。'))),
      h('section', {}, h('h2', {}, '写真からイベントを登録する'), h('ul', {}, li('チラシや掲示を、文字がはっきり写るように撮ります。'), li('「AIで読み取る」を押すと、日時・場所・メモが入ります。色の付いた欄は特に確かめてください。'), li('写真はGoogleのGeminiに送って読み取ります。人の顔や個人情報が写り込まないようにしてください。'))),
      h('section', {}, h('h2', {}, '公開範囲の決め方'), h('ul', {}, li(h('b', {}, '非公開'), '：自分だけ。新しい記録は必ずここから始まります。'), li(h('b', {}, '指定した会員に公開'), '：家族や友人などを一覧から選びます。名前の横のボタンを押すたびに、公開と非公開が切り替わります。'), li(h('b', {}, '登録会員に公開'), '：ログインした会員が見られます。'), li(h('b', {}, '非登録会員にも公開'), '：リンクを開いた人はだれでも見られます。')),
        h('p', {}, '公開しても、番地は町名までに隠します。自宅などの場所を知られたくないときは、「番地と正確な位置を見せる」を外したままにし、名前やメモにも番地を書かないでください。'), h('p', {}, 'LINEでは「LINEで送る」を押します。リンクだけが届き、公開範囲に入っていない人には中身が見えません。')),
      h('section', {}, h('h2', {}, '注意書きと免責事項'), CONSENTS.map(([, t, d]) => [h('h3', {}, t), h('p', {}, d)]))));
  }

  /* ---------- 起動 ---------- */
  document.getElementById('foot').append(
    h('p', {}, '価格は公開データから計算した参考値で、不動産鑑定評価や査定ではありません。'),
    h('p', {}, '出典：', h('a', { href: 'https://www.reinfolib.mlit.go.jp/', target: '_blank', rel: 'noopener' }, '国土交通省 不動産情報ライブラリ'), '、総務省「令和5年住宅・土地統計調査」（e-Stat）、国土地理院の各データを加工して作成。'),
    h('p', {}, 'このサービスは、国土交通省の不動産情報ライブラリのAPI機能を使用していますが、提供情報の最新性、正確性、完全性等が保証されたものではありません。このサービスは、政府統計総合窓口(e-Stat)のAPI機能を使用していますが、サービスの内容は国によって保証されたものではありません。'));
  window.addEventListener('souba:signedout', () => { me = null; lastResult = null; loginView(); });
  window.addEventListener('souba:addlisting', (e) => { if (me) listingsView(e.detail); });
  window.addEventListener('souba:mustchange', () => { if (me) { me.mustChange = true; forceChangeView(); } });

  (async function start() {
    if (token.get() && S.ready) {
      loading();
      try { me = await call('me'); enter(); return; } catch (e) { if (e.code !== 'AUTH') { loginView(); toast(e.message, true); return; } me = null; }
    }
    if (shareId() && S.ready) detailView(shareId()); else loginView();
  })();
})();
