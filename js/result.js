/* 検索結果の表示（検索直後と、保存した記録の両方で使う） */
(function () {
  'use strict';
  const S = window.Souba, { h, fmt, call, busy, toast, pref } = S;
  const KIND = { condo: 'マンション', house: '戸建', land: '土地' };
  const LEVEL = { 3: '参考度 高め', 2: '参考度 ふつう', 1: '参考度 低め' };

  /* AIのモードと思考レベル（サーバー側の許可リストと同じ） */
  const MODES = [['auto', '自動モード', 'ユーザーのニーズに適応'], ['helium', 'ヘリウム', '日々の暮らしをサポート（New）']];
  const THINKS = [['low', '低', '高速かつ効率的'], ['standard', '標準', 'バランスを取って詳しく'], ['high', '高', '徹底的に詳しく']];
  const pick = (list, k, d) => { const v = pref.get(k, d); return list.some((x) => x[0] === v) ? v : d; };
  const aiOptions = () => ({ mode: pick(MODES, 'mode', 'helium'), think: pick(THINKS, 'think', 'low') });

  let seq = 0;
  function segment(legend, list, value, onchange) {
    const name = 'seg' + (++seq);
    return h('fieldset', { class: 'seg' }, h('legend', {}, legend), list.map(([v, t, d]) =>
      h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange(v) }), h('span', {}, t, d && h('small', {}, d)))));
  }
  function aiSettings() {
    const o = aiOptions();
    return h('details', {}, h('summary', {}, 'AIのモードと思考レベル'),
      segment('モード', MODES, o.mode, (v) => pref.set('mode', v)), segment('思考レベル', THINKS, o.think, (v) => pref.set('think', v)));
  }

  /* ---------- 価格のものさし ---------- */
  const tip = h('div', { class: 'tip', hidden: true, role: 'tooltip' });
  function showTip(e, lines) {
    if (!tip.isConnected) document.body.append(tip);
    tip.replaceChildren(...lines.map((l) => h('div', {}, l))); tip.hidden = false;
    const b = e.currentTarget.getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.left = Math.max(8, Math.min(b.left + b.width / 2 - w / 2, document.documentElement.clientWidth - w - 8)) + window.scrollX + 'px';
    tip.style.top = Math.max(4, b.top - tip.offsetHeight - 8) + window.scrollY + 'px';
  }
  const hideTip = () => { tip.hidden = true; };

  function niceStep(span) {
    const raw = span / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw);
  }
  const compLines = (c, kind) => [fmt.yen(c.p), [c.t, c.l].filter(Boolean).join(' '),
    (kind === 'condo' ? '専有 ' : '土地 ') + c.a + '㎡' + (c.f ? '、延床 ' + c.f + '㎡' : ''), [c.y ? c.y + '年築' : '', fmt.quarter(c.q)].filter(Boolean).join('、')].filter(Boolean);

  function ruler(sec, est) {
    const kind = sec.kind;
    if (!sec.count) return h('div', { class: 'ruler' }, h('h3', {}, KIND[kind]), h('p', { class: 'sub' }, 'この市区町村では、最近の取引が見つかりませんでした。'));
    const prices = sec.comps.map((c) => c.p).sort((a, b) => a - b);
    const p95 = prices[Math.floor((prices.length - 1) * 0.95)] || 0;
    const max = Math.max(p95, sec.total.p75, est ? est.mid : 0) * 1.12, at = (v) => (v / max * 100) + '%';
    const step = niceStep(max), ticks = [];
    for (let v = 0; v <= max; v += step) ticks.push(v);
    const inside = sec.comps.filter((c) => c.p <= max), over = sec.comps.length - inside.length;
    const youPct = est ? est.mid / max * 100 : 0;
    return h('div', { class: 'ruler' },
      h('div', { class: 'ruler-head' }, h('h3', {}, KIND[kind]), h('span', {}, '中央値 ', h('b', {}, fmt.yen(sec.total.median)))),
      h('div', { class: 'track', role: 'img', 'aria-label': `${KIND[kind]}の取引価格。中央値${fmt.yen(sec.total.median)}、半分の取引は${fmt.yen(sec.total.p25)}から${fmt.yen(sec.total.p75)}の間` + (est ? `。この物件の推定は${fmt.yen(est.mid)}` : '') },
        h('div', { class: 'band', style: { left: at(sec.total.p25), width: at(sec.total.p75 - sec.total.p25) } }),
        h('div', { class: 'mid', style: { left: at(sec.total.median) } }),
        inside.map((c, i) => h('span', { class: 'dot', style: { left: at(c.p), top: (24 + (i * 17) % 42) + 'px' }, onmouseenter: (e) => showTip(e, compLines(c, kind)), onmouseleave: hideTip, onclick: (e) => showTip(e, compLines(c, kind)) })),
        est && h('div', { class: 'you', style: { left: at(est.mid) } }, h('i', { style: youPct > 60 ? { right: '0' } : { left: '-3px' } }, 'この物件 ' + fmt.yen(est.mid))),
        ticks.map((v) => h('span', { class: 'tick', style: { left: at(v) } }, v ? fmt.yen(v) : '0'))),
      h('p', { class: 'sub' }, `色の帯は、取引の半分が入る ${fmt.yen(sec.total.p25)}〜${fmt.yen(sec.total.p75)}。1㎡あたりの中央値は${fmt.yen(sec.unit.median)}${kind === 'house' ? '（土地面積で割った値）' : ''}。${sec.scope} ${sec.count}件（${fmt.quarter(sec.from)}から${fmt.quarter(sec.to)}）。`
        + (sec.count > sec.comps.length ? `点は新しい順に${sec.comps.length}件。` : '') + (over ? `右に収まらない高額の取引が${over}件あります。` : '')),
      sec.comps.length > 0 && h('details', {}, h('summary', {}, '取引の一覧を見る'), h('div', { class: 'scroll', tabindex: '0' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, '町名'), h('th', { class: 'n' }, '価格'), h('th', { class: 'n' }, kind === 'condo' ? '専有面積' : '土地面積'), kind === 'house' && h('th', { class: 'n' }, '延床'), kind === 'condo' && h('th', {}, '間取り'), kind !== 'land' && h('th', {}, '築年'), h('th', {}, '時期'), h('th', {}, '種別'))),
        h('tbody', {}, sec.comps.map((c) => h('tr', {}, h('td', {}, c.t), h('td', { class: 'n' }, fmt.yen(c.p)), h('td', { class: 'n' }, c.a + '㎡'), kind === 'house' && h('td', { class: 'n' }, c.f ? c.f + '㎡' : '―'), kind === 'condo' && h('td', {}, c.l || '―'), kind !== 'land' && h('td', {}, c.y ? c.y + '年' : '―'), h('td', {}, fmt.quarter(c.q)), h('td', {}, c.c ? '成約価格' : '取引価格'))))))));
  }

  function rentBlock(r) {
    if (!r.rent) return null;
    const key = r.rent.rows.some((x) => x.month) ? 'month' : 'm2';
    const rows = r.rent.rows.filter((x) => x[key]), max = Math.max(...rows.map((x) => x[key]));
    return h('div', { class: 'ruler' },
      h('div', { class: 'ruler-head' }, h('h3', {}, '賃貸'), r.rent.monthly && h('span', {}, `${r.rent.size}㎡なら月およそ `, h('b', {}, fmt.rent(r.rent.monthly)))),
      h('p', { class: 'sub' }, key === 'month' ? '民間の賃貸住宅の平均家賃（月額）' : '民間の賃貸住宅の1㎡あたり平均家賃（月額）'),
      h('div', { class: 'rents' }, rows.map((x) => h('div', { class: 'rent-row' }, h('span', {}, x.label), h('div', {}, h('div', { class: 'rent-bar', style: { width: x[key] / max * 100 + '%' } })), h('span', {}, fmt.rent(x[key]))))),
      h('p', { class: 'sub' }, `2023年の国の調査で、今住んでいる人が払っている家賃の平均です（${r.rent.by}は1㎡あたり${r.rent.rows[0].m2 ? r.rent.rows[0].m2.toLocaleString() + '円' : '不明'}）。募集中の家賃とは差があります。`));
  }

  function landBlock(r) {
    if (!r.land || !r.land.length) return null;
    return h('details', { open: true }, h('summary', {}, '近くの公的な地価（地価公示・地価調査）'), h('div', { class: 'scroll', tabindex: '0' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, '地点'), h('th', {}, '用途'), h('th', { class: 'n' }, '1㎡あたり'), h('th', { class: 'n' }, '前年比'), h('th', { class: 'n' }, '距離'), h('th', {}, '基準日'))),
      h('tbody', {}, r.land.map((l) => h('tr', {}, h('td', {}, l.name), h('td', {}, l.use), h('td', { class: 'n' }, Math.round(l.price).toLocaleString() + '円'), h('td', { class: 'n' }, l.change === null ? '―' : (l.change > 0 ? '+' : '') + l.change + '%'), h('td', { class: 'n' }, l.d === undefined ? '―' : l.d.toLocaleString() + 'm'), h('td', {}, l.at)))))));
  }

  /* ---------- 募集中の物件 ---------- */
  // 都道府県番号 → 各サイトの地方番号
  const region = (pref, table) => table[table.findIndex(([max]) => pref <= max)][1];
  const SUUMO = [[1, '010'], [7, '020'], [14, '030'], [20, '040'], [24, '050'], [30, '060'], [35, '080'], [39, '070'], [47, '090']];
  const YAHOO = [[1, '01'], [7, '02'], [14, '03'], [18, '04'], [19, '03'], [20, '04'], [24, '05'], [30, '06'], [35, '07'], [39, '08'], [47, '09']];
  function listingLinks(code) {
    if (!/^\d{5}$/.test(code || '')) return [];
    const p = code.slice(0, 2), sr = region(+p, SUUMO), yr = region(+p, YAHOO);
    const suumo = (bs) => (bs === '040' ? 'https://suumo.jp/jj/chintai/ichiran/FR301FC001/' : 'https://suumo.jp/jj/bukken/ichiran/JJ012FC001/') + `?ar=${sr}&bs=${bs}&ta=${p}&sc=${code}`;
    const yahoo = (path) => `https://realestate.yahoo.co.jp/${path}/search/${yr}/${p}/${code}/`;
    return [['rent', '賃貸', '040', 'rent'], ['condo', '中古マンション', '011', 'used/mansion'], ['house', '中古の戸建', '021', 'used/house'], ['house', '新築の戸建', '020', 'new/house'], ['land', '土地', '030', 'land']]
      .map(([kind, label, bs, path]) => ({ kind, label, sites: [['SUUMO', suumo(bs)], ['Yahoo!不動産', yahoo(path)]] }));
  }

  /** 答えは書き換えず、根拠になった文の後ろに出典番号を付ける（位置はUTF-8のバイト数で届く） */
  function groundedText(d) {
    const bytes = new TextEncoder().encode(d.text), dec = new TextDecoder(), out = [];
    let at = 0;
    d.supports.filter((s) => s.end > 0 && s.end <= bytes.length).sort((a, b) => a.end - b.end).forEach((s) => {
      out.push(dec.decode(bytes.slice(at, s.end))); at = Math.max(at, s.end);
      s.src.filter((i) => d.sources[i]).forEach((i) => out.push(h('a', { class: 'cite', href: d.sources[i].url, target: '_blank', rel: 'noopener', 'aria-label': `出典${i + 1} ${d.sources[i].title}` }, String(i + 1))));
    });
    out.push(dec.decode(bytes.slice(at)));
    return h('p', { class: 'talk' }, out);
  }

  function listingBlock(r, ids, own) {
    const all = listingLinks(r.place.code), out = h('div', { 'aria-live': 'polite' });
    if (!all.length) return null;
    const line = (x) => h('div', { class: 'find-row' }, h('b', {}, x.label), h('span', { class: 'row' }, x.sites.map(([n, u]) => h('a', { class: 'btn-quiet', href: u, target: '_blank', rel: 'noopener', 'aria-label': `${n}で${r.place.city}の${x.label}を見る` }, n))));
    const buy = all.filter((x) => x.kind !== 'rent').sort((a, b) => (b.kind === r.spec.kind) - (a.kind === r.spec.kind)); // しらべた種類を先に
    let lastDeal = 'buy';
    const search = (deal, label) => h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, '探しています…', async () => {
      lastDeal = deal;
      out.replaceChildren(h('p', { class: 'sub' }, '募集中の物件をGoogle検索で探しています。1分ほどかかることがあります。'));
      let d;
      try { d = await call('findListings', { ...ids(), ...aiOptions(), deal }); } catch (x) { out.replaceChildren(h('p', { class: 'notice' }, x.message)); return; }
      const sug = d.suggestions && h('iframe', { class: 'suggest', title: 'Google検索の候補', sandbox: 'allow-popups allow-popups-to-escape-sandbox', srcdoc: '<base target="_blank">' + d.suggestions });
      out.replaceChildren(h('h3', {}, label), groundedText(d), h('ol', { class: 'sources' }, d.sources.map((s, i) => s && h('li', { value: i + 1 }, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title)))), sug || '',
        h('p', { class: 'sub' }, 'AIがGoogle検索で見つけた内容です。募集が終わっていたり、金額が変わっていたりすることがあるので、必ずリンク先で確かめてください。'),
        h('button', { class: 'btn', type: 'button', onclick: (ev) => { const b = ev.currentTarget; busy(b, '記録中…', async () => { await call('saveFind', { ...ids(), deal, text: d.text }); b.replaceWith(h('p', { role: 'status' }, h('b', {}, '記録しました。'), '「記録」の「さがした物件」で見返せます。')); }); } }, 'この結果を記録する'),
        h('p', { class: 'sub' }, '残るのは文章だけで、リンクは残りません。リンクも残したい物件は、下の「気になる物件を登録する」から登録してください。'));
    }) }, label);
    return h('section', { class: 'panel block noprint' }, h('h2', {}, '募集中の物件'), h('p', {}, `${r.place.pref}${r.place.city}で募集中の物件を、各サイトで開きます。`),
      h('div', { class: 'finds' }, h('div', {}, h('h3', {}, '借りる'), all.filter((x) => x.kind === 'rent').map(line)), h('div', {}, h('h3', {}, '買う'), buy.map(line))),
      own && [h('h3', {}, 'AIに探してもらう'), h('p', { class: 'sub' }, `${r.place.town || r.place.city}の近くで募集中の物件を、ここに一覧で表示します。`), h('div', { class: 'row field' }, search('rent', '賃貸を探す'), search('buy', '販売中を探す')), out,
        h('h3', { style: { 'margin-top': '1.2rem' } }, '家族や友人に見せたい物件があったら'), h('p', { class: 'sub' }, '番号のリンクで物件ページを開き、ページの文章か画面の画像を貼り付けると、AIが価格や間取りを読み取って入力します。登録した物件は、選んだ人に公開したり、LINEで送ったりできます。'),
        h('button', { class: 'btn-quiet', type: 'button', onclick: () => window.dispatchEvent(new CustomEvent('souba:addlisting', { detail: { address: r.place.area, kind: r.spec.kind, deal: lastDeal } })) }, '気になる物件を登録する')]);
  }

  /* ---------- 地図 ---------- */
  function mapBlock(r, onMove) {
    const box = h('div', { class: 'map', 'aria-label': '対象地点の地図' }), p = r.place;
    const links = p.masked ? h('p', { class: 'sub' }, '登録した人の設定により、位置はおおよそ（約1km単位）で表示しています。')
      : h('p', { class: 'row' }, h('a', { href: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, target: '_blank', rel: 'noopener' }, 'Googleマップで見る'), h('a', { href: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}`, target: '_blank', rel: 'noopener' }, 'ストリートビューで見る'));
    requestAnimationFrame(() => {
      if (!window.L || !box.isConnected) return;
      const m = L.map(box, { scrollWheelZoom: false }).setView([p.lat, p.lng], p.masked ? 13 : 16);
      L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>' }).addTo(m);
      if (p.masked) L.circle([p.lat, p.lng], { radius: 700, color: '#c4361a' }).addTo(m);
      else L.circleMarker([p.lat, p.lng], { radius: 10, color: '#fff', weight: 3, fillColor: '#c4361a', fillOpacity: 1 }).addTo(m).bindTooltip('対象の地点');
      (r.land || []).forEach((l) => { if (l.lat) L.circleMarker([l.lat, l.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#17604a', fillOpacity: 1 }).addTo(m).bindTooltip(h('span', {}, `${l.name} ${Math.round(l.price).toLocaleString()}円/㎡`)); });
      if (onMove) m.on('click', (e) => {
        const c = e.latlng.lat.toFixed(6) + ', ' + e.latlng.lng.toFixed(6);
        const b = h('button', { class: 'btn-quiet', type: 'button', onclick: () => onMove(c) }, 'この地点で調べ直す');
        L.popup().setLatLng(e.latlng).setContent(b).openOn(m);
      });
    });
    return h('div', { class: 'block' }, box, onMove && h('p', { class: 'sub' }, '位置がずれているときは、地図の正しい場所を押すと調べ直せます。'), links);
  }

  /* ---------- 読み上げ・AI・Drive・Earth Studio ---------- */
  function speechRow(r, ids, own) {
    const cache = {};
    const lines = () => r.narration.concat(r.comment ? [r.comment] : []);
    const btn = h('button', { class: 'btn-quiet', type: 'button', 'aria-pressed': 'false', onclick: () => {
      if (btn.getAttribute('aria-pressed') === 'true') { S.stopSpeaking(); return; }
      S.speak(lines(), cache, (on) => { btn.textContent = on ? '読み上げを止める' : '読み上げる'; btn.setAttribute('aria-pressed', String(on)); });
    } }, '読み上げる');
    const save = own && h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => busy(e.currentTarget, '音声を作成中…', async () => {
      const wav = await S.buildWav(lines(), cache);
      const b64 = await new Promise((ok, ng) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.onerror = ng; f.readAsDataURL(wav); });
      await call('saveToDrive', { ...ids(), what: 'audio', data: b64 }); toast('読み上げ音声をDriveに保存しました。「記録」の「Driveのファイル」で開けます。');
    }) }, '音声をDriveに保存');
    return h('div', { class: 'row' }, btn, save);
  }

  function aiBlock(r, ids) {
    const out = h('div', { 'aria-live': 'polite' }, r.comment && h('p', { class: 'talk' }, r.comment));
    const q = h('input', { type: 'text', maxlength: '500', id: 'ai-q', placeholder: '例：戸建とマンションでは、どちらの取引が多いですか' });
    const answers = h('div', { 'aria-live': 'polite' });
    return h('section', { class: 'panel block noprint' }, h('h2', {}, 'AIに聞く'),
      h('p', { class: 'sub' }, '価格の計算にはAIを使っていません。AIは、上の数字の読み方を言葉で説明します。'), aiSettings(),
      h('div', { class: 'field' }, h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.currentTarget, '考えています…', async () => {
        const a = await call('explain', { ...ids(), ...aiOptions() }); r.comment = a.text; out.replaceChildren(h('p', { class: 'talk' }, a.text));
      }) }, 'この相場を解説してもらう')), out,
      h('label', { for: 'ai-q' }, '質問する'), h('div', { class: 'pair field' }, q, S.micButton(q)),
      h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => { S.stopListening(); const text = q.value.trim(); if (!text) { q.focus(); return; } busy(e.currentTarget, '考えています…', async () => {
        const a = await call('explain', { ...ids(), ...aiOptions(), question: text });
        answers.prepend(h('div', { class: 'field' }, h('p', {}, h('b', {}, text)), h('p', { class: 'talk' }, a.text))); q.value = '';
      }); } }, '質問を送る'), answers);
  }

  function assetBlock(r, ids) {
    const p = r.place, coord = `${p.lat}, ${p.lng}`;
    const save = (what, label, done) => h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => busy(e.currentTarget, '保存中…', async () => { await call('saveToDrive', { ...ids(), what }); toast(done + 'をDriveに保存しました。「記録」の「Driveのファイル」で開けます。'); }) }, label);
    return h('section', { class: 'panel block noprint' }, h('h2', {}, '資料にする'),
      h('h3', {}, 'Google Drive'), h('p', { class: 'row' }, save('report', '相場レポートを保存', '相場レポート'), save('kml', 'Earth Studio用ファイルを保存', 'KMLファイル')),
      h('details', {}, h('summary', {}, 'Google Earth Studioで上空からの映像を作る'),
        h('ol', {},
          h('li', {}, h('button', { class: 'btn-quiet', type: 'button', onclick: (e) => busy(e.currentTarget, null, async () => { const k = await call('buildKml', ids()); S.download(new Blob([k.text], { type: 'application/vnd.google-earth.kml+xml' }), k.name); }) }, 'KMLファイルをダウンロード'), ' 対象地点と、カメラが回る半径400mの目安が入っています。'),
          h('li', {}, 'パソコンのChromeで ', h('a', { href: 'https://earth.google.com/studio/', target: '_blank', rel: 'noopener' }, 'Google Earth Studio'), ' を開きます（Googleアカウントでの利用申請が必要です）。'),
          h('li', {}, 'Quick Startの「Orbit」を選び、中心に次の座標を入れます。', h('br'), h('b', {}, coord), ' ', h('button', { class: 'link', type: 'button', onclick: () => copy(coord, '座標をコピーしました。') }, '座標をコピー')),
          h('li', {}, 'Overlaysのメニューから、手順1のKMLファイルを読み込みます。'),
          h('li', {}, '書き出した映像では、画面に入る「Google Earth」などの権利表示を消さずに使ってください。'))));
  }

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const t = h('textarea', { style: { position: 'fixed', opacity: '0' } }); t.value = text; document.body.append(t); t.select();
      const ok = document.execCommand('copy'); t.remove();
      if (!ok) { toast('コピーできませんでした。長押しして選択してください。', true); return; }
    }
    toast(msg);
  }

  /** opt: { own, ids(): 検索結果か記録のID, onMove } */
  function renderResult(r, opt) {
    const e = r.estimate, sp = r.spec;
    const cond = [KIND[sp.kind], sp.area && (sp.kind === 'condo' ? '専有 ' : '土地 ') + sp.area + '㎡', sp.floor && '延床 ' + sp.floor + '㎡', sp.year && sp.year + '年築'].filter(Boolean).join('、');
    return h('div', {},
      r.notices.map((n) => h('p', { class: 'notice' }, n)),
      h('div', { class: 'plate' }, h('div', { class: 'plate-in' },
        h('div', {}, h('p', {}, r.place.pref + r.place.city), h('h2', {}, r.place.town || r.place.city), r.place.address !== r.place.area && h('p', {}, r.place.address), h('p', {}, cond)),
        e ? h('div', { class: 'right' }, h('p', {}, '推定価格（参考）'), h('p', { class: 'price' }, '約' + fmt.yen(e.mid)), h('p', {}, `目安の幅 ${fmt.yen(e.low)}〜${fmt.yen(e.high)}`), h('span', { class: 'sure' }, LEVEL[e.level] || LEVEL[1]))
          : h('div', { class: 'right' }, h('p', {}, '推定価格は計算できませんでした')))),
      e && h('p', { class: 'sub' }, `計算のしかた：${e.basis}。${e.scope} ${e.n}件の中央値と、25〜75％の幅です。` + (e.unit ? '' : '面積を入れると、より近い金額になります。') + 'AIの予想や、不動産鑑定・査定ではありません。'),
      opt.canSpeak && h('div', { class: 'block noprint' }, speechRow(r, opt.ids, opt.own)),
      mapBlock(r, opt.onMove),
      h('section', { class: 'block' }, h('h2', {}, '周辺の相場'), rentBlock(r), ['house', 'condo', 'land'].filter((k) => r.sections[k]).map((k) => ruler(r.sections[k], e && e.kind === k ? e : null)), landBlock(r)),
      listingBlock(r, opt.ids, opt.own),
      opt.own ? [aiBlock(r, opt.ids), assetBlock(r, opt.ids)] : r.comment && h('section', { class: 'block' }, h('h2', {}, 'AIの解説'), h('p', { class: 'talk' }, r.comment)));
  }

  window.addEventListener('scroll', hideTip, { passive: true });
  Object.assign(S, { renderResult, aiSettings, aiOptions, segment, copy, KIND, listingLinks });
})();
