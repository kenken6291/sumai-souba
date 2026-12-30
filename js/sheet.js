/* 気になる物件を、Excel・スプレッドシートとまとめてやり取りする */
(function () {
  'use strict';
  const S = window.Souba, { h, call, busy, toast } = S;
  const STATUS = ['検討中', '問い合わせ済み', '内見予定', '内見済み', '見送り', '決定'];
  const DEAL = { rent: '賃貸', buy: '売買' }, KIND = { condo: 'マンション', house: '戸建', land: '土地' };
  const VIS = { private: '非公開', public: '非登録会員にも公開', members: '登録会員に公開', selected: '指定した会員に公開' };
  const MAX_ROWS = 300;
  // key, 見出し, 列幅, 文字数の上限, 取り込みで認める別の見出し
  const COLS = [
    ['name', '物件名', 32, 60, ['名称', '物件', 'タイトル']], ['price', '価格・家賃', 16, 40, ['価格', '家賃', '賃料', '販売価格', '金額']],
    ['url', '物件ページのURL', 44, 1000, ['url', 'リンク', '物件url', 'ページ']], ['deal', '賃貸・売買', 11, 20, ['借りる・買う', '取引', '区分']],
    ['kind', '種類', 13, 20, ['種別', '物件種別', '物件の種類']], ['address', '所在地', 34, 120, ['住所', '場所']], ['layout', '間取り', 10, 20, ['間取']],
    ['size', '広さ', 11, 20, ['面積', '専有面積', '広さ(m2)']], ['station', '最寄り駅', 24, 60, ['最寄駅', '駅', '交通']], ['status', '進み具合', 15, 20, ['状況', 'ステータス']],
    ['note', 'メモ', 40, 1000, ['備考', 'コメント']], ['recordId', '管理番号（変更しない）', 38, 60, ['管理番号']]
  ];
  const VIS_HEAD = '公開範囲（参考）';
  const norm = (s) => String(s).normalize('NFKC').replace(/[\s_]/g, '').toLowerCase();

  /* ---------- 書き出し ---------- */
  const toRow = (r) => COLS.map(([k]) => (k === 'recordId' ? r.recordId : k === 'note' ? r.note : k === 'deal' ? DEAL[r.data.deal] : k === 'kind' ? KIND[r.data.kind] : r.data[k]) || '');
  const stamp = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}`; };

  let libs = null;
  const excel = () => (libs = libs || new Promise((ok, ng) => {
    if (window.ExcelJS) { ok(window.ExcelJS); return; }
    const s = h('script', { src: 'vendor/exceljs/exceljs.min.js' });
    s.onload = () => ok(window.ExcelJS); s.onerror = () => { libs = null; s.remove(); ng(new S.ApiError('NETWORK', 'Excel用の部品を読み込めませんでした。通信状態を確認してください。')); };
    document.head.append(s);
  }));

  async function buildBook(items, memos) {
    const X = await excel(), wb = new X.Workbook(), font = { name: 'Yu Gothic', size: 11 };
    const head = (ws) => { const r = ws.getRow(1); r.height = 24; r.eachCell((c) => { c.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17604A' } }; c.alignment = { vertical: 'middle' }; }); ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }]; };
    const ws = wb.addWorksheet('物件');
    ws.columns = COLS.map(([k, t, w]) => ({ key: k, header: t, width: w })).concat({ key: 'vis', header: VIS_HEAD, width: 22 });
    items.forEach((r) => {
      const row = ws.addRow(toRow(r).concat(VIS[r.visibility] || '')), u = r.data.url;
      if (/^https?:\/\//.test(u)) { const c = row.getCell(3); c.value = { text: u, hyperlink: u }; }
    });
    const last = Math.max(items.length + 1, 1) + 100;
    for (let n = 2; n <= last; n++) {
      const row = ws.getRow(n);
      for (let c = 1; c <= COLS.length + 1; c++) { const cell = row.getCell(c); cell.numFmt = '@'; cell.font = c === 3 && cell.value ? { ...font, color: { argb: 'FF17604A' }, underline: true } : c > COLS.length - 1 ? { ...font, color: { argb: 'FF7A857F' } } : font; cell.alignment = { vertical: 'top', wrapText: c === 11 }; }
      [[4, Object.values(DEAL)], [5, Object.values(KIND)], [10, STATUS]].forEach(([c, list]) => { row.getCell(c).dataValidation = { type: 'list', allowBlank: true, formulae: ['"' + list.join(',') + '"'], showErrorMessage: true, errorTitle: '選び直してください', error: list.join('、') + 'から選んでください。' }; });
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS.length + 1 } };
    head(ws);
    if (memos.length) {
      const m = wb.addWorksheet('さがした物件のメモ');
      m.columns = [{ header: '町名', width: 36 }, { header: '賃貸・売買', width: 12 }, { header: '記録した日', width: 14 }, { header: '自分のメモ', width: 80 }];
      memos.forEach((f) => { m.addRow([f.area, DEAL[f.deal], new Date(f.createdAt).toLocaleDateString('ja-JP'), f.note]).eachCell((c) => { c.font = font; c.alignment = { vertical: 'top', wrapText: true }; }); });
      head(m);
    }
    const g = wb.addWorksheet('使い方'); g.getColumn(1).width = 100;
    ['「物件」シートに書き足したり直したりして、アプリの「物件」→「まとめて書き出す・取り込む」から取り込みます。', '新しい物件は、下の空いた行に書きます。必ず要るのは物件名だけです。管理番号は空のままにします。',
      '管理番号が入っている行は、今ある物件の書き換えになります。管理番号は変えないでください。', '空欄にして取り込むと、その項目は空になります。',
      '行を消して取り込んでも、アプリの物件は消えません。消すときはアプリで削除します。', '公開範囲は見るだけの欄です。変えるときはアプリで変えます。新しい物件は非公開で登録されます。'].forEach((t) => { const c = g.addRow([t]).getCell(1); c.font = font; c.alignment = { wrapText: true }; });
    return wb;
  }

  // 表に貼ったとき計算式として動かないよう、= + - @ で始まる文字には ' を付ける
  const safe = (v) => (/^[=+\-@\t]/.test(v) ? "'" + v : v);
  const unsafe = (v) => v.replace(/^'(?=[=+\-@])/, '');
  const cellOut = (v) => { const s = safe(String(v)); return /[\t\n\r"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toTsv = (items) => [COLS.map((c) => c[1]).concat(VIS_HEAD)].concat(items.map((r) => toRow(r).concat(VIS[r.visibility] || ''))).map((r) => r.map(cellOut).join('\t')).join('\n');

  /* ---------- 読み取り ---------- */
  function parseText(text, delim) {
    const rows = []; let row = [], cur = '', q = false;
    text = text.replace(/^\ufeff/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"' && cur === '') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.map((r) => r.map((v) => ({ t: unsafe(v.trim()) })));
  }
  const guessDelim = (t) => { const l = t.split('\n')[0]; return l.split('\t').length > 1 ? '\t' : ','; };

  function decode(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('shift_jis').decode(buf); } // 日本語版Excelの古いCSV
  }

  function cellIn(v) {
    if (v === null || v === undefined) return { t: '' };
    if (v instanceof Date) return { t: v.toLocaleDateString('ja-JP', { timeZone: 'UTC' }) };
    if (typeof v === 'object') {
      const link = typeof v.hyperlink === 'string' ? v.hyperlink : '';
      if (v.richText) return { t: v.richText.map((x) => x.text).join('').trim(), link };
      if (v.error) return { t: '' };
      if (v.result !== undefined) return { ...cellIn(v.result), link };
      if (v.text !== undefined) return { t: cellIn(v.text).t, link };
      return { t: '' };
    }
    return { t: unsafe(String(v).trim()) };
  }

  async function readFile(file) {
    if (file.size > 5e6) throw new S.ApiError('INPUT', 'ファイルが大きすぎます。5MB以下にしてください。');
    const buf = await file.arrayBuffer();
    if (/\.(csv|tsv|txt)$/i.test(file.name)) { const t = decode(buf); return parseText(t, guessDelim(t)); }
    if (!/\.xlsx$/i.test(file.name)) throw new S.ApiError('INPUT', 'Excel（.xlsx）かCSVを選んでください。古い .xls は、Excelで .xlsx に保存し直してください。');
    const X = await excel(), wb = new X.Workbook();
    try { await wb.xlsx.load(buf); } catch (e) { throw new S.ApiError('INPUT', 'このExcelファイルは開けませんでした。パスワード付きの場合は、外してからお試しください。'); }
    const all = wb.worksheets.map((ws) => { const rows = []; ws.eachRow({ includeEmpty: true }, (r, n) => { if (n > 2000) return; const a = []; for (let c = 1; c <= Math.min(ws.columnCount, 60); c++) a.push(cellIn(r.getCell(c).value)); rows.push(a); }); return { name: ws.name, rows }; });
    return (all.find((s) => s.name === '物件' && findHead(s.rows)) || all.find((s) => findHead(s.rows)) || { rows: [] }).rows;
  }

  function findHead(rows) {
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const map = {};
      rows[i].forEach((c, j) => { const n = norm(c.t); const hit = n && COLS.find(([k, t, , , alt]) => map[k] === undefined && (norm(t) === n || alt.some((a) => norm(a) === n))); if (hit) map[hit[0]] = j; });
      if (map.name !== undefined && Object.keys(map).length >= 2) return { at: i, map };
    }
    return null;
  }

  /** 表 → 取り込み候補。1行ずつ「新規・更新・変更なし・とばす・エラー」に分ける */
  function plan(rows, current) {
    const head = findHead(rows);
    if (!head) throw new S.ApiError('INPUT', '見出しの行が見つかりませんでした。1行目に「物件名」と、「価格・家賃」や「物件ページのURL」などの見出しを入れてください。');
    const { at, map } = head, has = (k) => map[k] !== undefined, byId = new Map(current.map((r) => [r.recordId, r])), seenId = new Set(), out = [];
    const keys = new Set(current.flatMap((r) => dupKeys(r.data)));
    rows.slice(at + 1).forEach((cells, i) => {
      const get = (k) => (has(k) && cells[map[k]]) || { t: '' };
      const content = COLS.filter(([k]) => k !== 'recordId').some(([k]) => get(k).t);
      if (!content) return;
      const row = { line: at + 2 + i, errors: [] }, id = get('recordId').t, old = byId.get(id);
      const base = old ? { ...old.data } : { name: '', deal: '', kind: 'condo', price: '', url: '', address: '', layout: '', size: '', station: '', status: STATUS[0] };
      const v = base; let note = old ? old.note : '';
      ['name', 'price', 'address', 'layout', 'size', 'station'].forEach((k) => { if (has(k)) v[k] = get(k).t; });
      if (has('note')) note = get('note').t;
      const p = get('price'), num = Number(p.t.replace(/,/g, ''));
      if (p.t && num >= 10000) v.price = num.toLocaleString() + '円'; // 58800000 → 58,800,000円
      if (/^\d+(\.\d+)?$/.test(get('size').t)) v.size = get('size').t + '㎡';
      if (has('url')) { const c = get('url'), m = ((/https?:/.test(c.t) ? c.t : c.link) || c.t).match(/https?:\/\/[^\s<>"'「」、。]+/); if (c.t && !m) row.errors.push('URLは https:// から始まるものにしてください'); v.url = m ? m[0] : ''; }
      if (!v.url && !old && /^https?:/.test(get('name').link || '')) v.url = get('name').link; // 物件名にリンクが付いた表
      const d = get('deal').t;
      if (has('deal') && d) { if (/売|買|購入|分譲/.test(d)) v.deal = 'buy'; else if (/賃|借|貸/.test(d)) v.deal = 'rent'; else row.errors.push('賃貸・売買は「賃貸」か「売買」にしてください'); }
      if (!v.deal) v.deal = has('price') && /家賃|賃料/.test(rows[at][map.price].t) && !/価格/.test(rows[at][map.price].t) ? 'rent' : guessDeal(v.price);
      const kd = get('kind').t;
      if (has('kind') && kd) { if (/土地/.test(kd)) v.kind = 'land'; else if (/戸建|一軒家|テラス/.test(kd)) v.kind = 'house'; else if (/マンション|アパート|ハイツ|コーポ/.test(kd)) v.kind = 'condo'; else row.errors.push('種類は「マンション」「戸建」「土地」から選んでください'); }
      const st = get('status').t;
      if (has('status') && st) { if (STATUS.includes(st)) v.status = st; else row.errors.push('進み具合は「' + STATUS.join('」「') + '」から選んでください'); }
      if (!v.name) row.errors.push('物件名がありません');
      COLS.forEach(([k, t, , max]) => { if (k !== 'recordId' && String(k === 'note' ? note : v[k] || '').length > max) row.errors.push(`${t}は${max}文字までです`); });
      if (id && !old) row.errors.push('この管理番号の物件がありません。新しく登録するなら、管理番号を空にしてください');
      if (old && seenId.has(id)) row.errors.push('同じ管理番号の行が2つあります');
      seenId.add(id);
      Object.assign(row, { listing: v, note, recordId: old ? id : '' });
      if (row.errors.length) row.type = 'error';
      else if (old) {
        row.changes = COLS.filter(([k]) => k !== 'recordId').map(([k, t]) => { const f = (o, n) => (k === 'note' ? n : k === 'deal' ? DEAL[o.deal] : k === 'kind' ? KIND[o.kind] : o[k]) || '', a = f(old.data, old.note), b = f(v, note); return a === b ? null : `${t}：${a || '（空）'} → ${b || '（空）'}`; }).filter(Boolean);
        row.type = row.changes.length ? 'update' : 'same';
      } else { const ks = dupKeys(v); row.type = ks.some((k) => keys.has(k)) ? 'dup' : 'new'; ks.forEach((k) => keys.add(k)); }
      out.push(row);
    });
    if (!out.length) throw new S.ApiError('INPUT', '見出しの下に、物件の行がありませんでした。');
    if (out.length > MAX_ROWS) throw new S.ApiError('INPUT', `一度に取り込めるのは${MAX_ROWS}件までです。`);
    return out;
  }
  const dupKeys = (d) => (d.url ? ['u' + d.url] : ['n' + norm(d.name) + '|' + norm(d.address) + '|' + norm(d.price)]);
  /** 賃貸か売買かの欄がないとき、金額から見当をつける（100万円未満なら賃貸） */
  function guessDeal(price) {
    const t = String(price).normalize('NFKC').replace(/,/g, '');
    if (/億/.test(t)) return 'buy';
    const m = t.match(/(\d+(?:\.\d+)?)\s*(万)?/);
    return m && Number(m[1]) * (m[2] ? 10000 : 1) >= 1000000 ? 'buy' : m ? 'rent' : 'buy';
  }

  /* ---------- 画面 ---------- */
  function panel(done) {
    const result = h('div', { 'aria-live': 'polite' });
    const current = () => call('exportListings');
    async function preview(rows) {
      const cur = await current(), list = plan(rows, cur), n = (t) => list.filter((r) => r.type === t).length;
      const LABEL = { new: '新しく登録', update: '書き換え', same: '変更なし', dup: '登録済み（とばす）', error: '直してください' };
      const todo = list.filter((r) => r.type === 'new' || r.type === 'update'), bad = n('error');
      const go = h('button', { class: 'btn', type: 'button', disabled: !todo.length, onclick: (e) => busy(e.currentTarget, '取り込んでいます…', async () => {
        const r = await call('importListings', { items: todo.map((x) => ({ recordId: x.recordId, listing: x.listing, note: x.note, line: x.line })) });
        toast(`取り込みました。新しく${r.created}件、書き換え${r.updated}件です。`); done();
      }) }, todo.length ? `${todo.length}件を取り込む` : '取り込む物件がありません');
      result.replaceChildren(h('h3', {}, '取り込む前の確認'),
        h('p', {}, `新しく登録 ${n('new')}件、書き換え ${n('update')}件、変更なし ${n('same')}件、登録済み ${n('dup')}件` + (bad ? `、直しが必要 ${bad}件` : '')),
        bad ? h('p', { class: 'notice' }, `${bad}件は取り込みません。表を直してから、もう一度読み込んでください。`) : '',
        h('div', { class: 'scroll plan', tabindex: '0' }, h('table', {}, h('thead', {}, h('tr', {}, ['行', '結果', '物件名', '価格・家賃', '区分', '内容'].map((t) => h('th', {}, t)))),
          h('tbody', {}, list.map((r) => h('tr', { class: r.type === 'error' ? 'bad' : null }, h('td', {}, r.line), h('td', {}, h('b', {}, LABEL[r.type])), h('td', {}, r.listing.name || '―'), h('td', {}, r.listing.price || '―'), h('td', {}, DEAL[r.listing.deal] + '・' + KIND[r.listing.kind]),
            h('td', { class: 'wrap' }, r.type === 'error' ? r.errors.join('。') : r.type === 'update' ? r.changes.join('、') : r.listing.url || r.listing.address)))))),
        h('p', { class: 'sub' }, '新しい物件は非公開で登録します。書き換えても、公開範囲は変わりません。表にない物件が消えることもありません。'), go);
      result.scrollIntoView({ block: 'nearest' });
    }
    const file = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { result.replaceChildren(); busy(pick, '読み取り中…', async () => preview(await readFile(f))); } } });
    const pick = h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Excel・CSVを選ぶ');
    const area = h('textarea', { rows: '4', id: 'im-paste', placeholder: '見出しの行も含めてコピーし、ここに貼り付けます' }), url = h('input', { type: 'text', inputmode: 'url', id: 'im-url', maxlength: '500', placeholder: 'https://docs.google.com/spreadsheets/d/…' });
    return h('details', { class: 'panel noprint' }, h('summary', {}, 'まとめて書き出す・取り込む'),
      h('h3', {}, '書き出す'), h('p', { class: 'sub' }, '登録した物件を、URLも含めて全部書き出します。物件がなければ、記入用の空の表になります。'),
      h('div', { class: 'row field' },
        h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, '作成中…', async () => {
          const [items, finds] = await Promise.all([current(), call('listFinds')]), wb = await buildBook(items, finds.filter((f) => f.note));
          S.download(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `気になる物件_${stamp()}.xlsx`); toast(`${items.length}件を書き出しました。`);
        }) }, 'Excelに書き出す'),
        h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => busy(e.currentTarget, '準備中…', async () => { let n = 0;
          const text = current().then((items) => { n = items.length; return toTsv(items); }), msg = () => `${n}件をコピーしました。スプレッドシートのA1に貼り付けてください。`;
          try { // Safariは、押した直後にコピーを始めないと許可されない
            await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]); await text; toast(msg());
          } catch (x) { const t = await text; await S.copy(t, msg()); }
        }) }, 'スプレッドシート用にコピー'),
        h('a', { class: 'btn-quiet', href: 'https://sheets.new', target: '_blank', rel: 'noopener' }, '新しいスプレッドシートを開く')),
      h('h3', {}, '取り込む'), h('p', { class: 'sub' }, '取り込む前に、内容を確認する画面が出ます。'), h('div', { class: 'field' }, pick, file),
      h('div', { class: 'field' }, h('label', { for: 'im-paste' }, 'スプレッドシートから貼り付ける'), area, h('button', { class: 'btn-quiet', type: 'button', style: { 'margin-top': '.5rem' }, onclick: (e) => busy(e.currentTarget, '読み取り中…', async () => { result.replaceChildren(); if (!area.value.trim()) { area.focus(); throw new S.ApiError('INPUT', '表をコピーして貼り付けてください。'); } await preview(parseText(area.value, guessDelim(area.value))); }) }, '貼り付けた表を読み取る')),
      h('details', {}, h('summary', {}, 'スプレッドシートのURLから取り込む'), h('p', { class: 'sub' }, '共有設定が「リンクを知っている全員」の表だけ読めます。ほかの人に見せたくない表は、上の貼り付けを使ってください。'), h('label', { for: 'im-url' }, 'スプレッドシートのURL'), h('div', { class: 'pair field' }, url, h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => busy(e.currentTarget, '読み取り中…', async () => { result.replaceChildren(); const d = await call('readSheet', { url: url.value }); await preview(parseText(d.csv, ',')); }) }, '読み取る'))),
      result);
  }

  Object.assign(S, { sheetPanel: panel, dupKeys, _sheet: { parseText, plan, toTsv, guessDeal, cellIn, buildBook, readFile } });
})();
