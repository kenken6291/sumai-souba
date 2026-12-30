const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { createGas, sampleFetch } = require('./mock-gas.js');
const ALL = { notice: true, disclaimer: true, responsibility: true, dispute: true };
const pwOf = (gas) => gas.mails.filter((m) => /仮パスワード：/.test(m.body)).at(-1).body.match(/仮パスワード： (\S+)/)[1];
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r.data; };
const ng = (r, code) => { assert.equal(r.ok, false); assert.equal(r.code, code, r.message); };
const setup = (over) => createGas({ fetch: sampleFetch(over) });
function member(gas, email, nick) {
  ok(gas.call('register', { email, nickname: nick, consents: ALL }));
  const s = ok(gas.call('login', { email, password: pwOf(gas) }));
  ok(gas.call('changePassword', { newPassword: 'newpass123' }, s.token));
  return s.token;
}

test('同意が1つでも欠けると登録できない', () => {
  const gas = setup();
  for (const k of Object.keys(ALL)) ng(gas.call('register', { email: 'a@example.com', nickname: 'a', consents: { ...ALL, [k]: false } }), 'CONSENT');
  assert.equal(gas.mails.length, 0);
});

test('仮パスワードは MAIL_FROM から届き、変更するまで他の機能は使えない', () => {
  const gas = setup();
  ok(gas.call('register', { email: 'A@Example.com', nickname: '=1+1', consents: ALL }));
  assert.equal(gas.mails[0].from, 'info@example.com');
  const s = ok(gas.call('login', { email: 'a@example.com', password: pwOf(gas) }));
  assert.equal(s.user.mustChange, true); assert.equal(s.user.nickname, '=1+1');
  ng(gas.call('search', { input: '東京都千代田区丸の内1-9-1' }, s.token), 'MUST_CHANGE');
  ng(gas.call('listRecords', { scope: 'members' }, s.token), 'AUTH');
  ng(gas.call('changePassword', { newPassword: 'short1' }, s.token), 'INPUT');
  ng(gas.call('changePassword', { newPassword: pwOf(gas) }, s.token), 'INPUT');
  ok(gas.call('changePassword', { newPassword: 'newpass123' }, s.token));
  ok(gas.call('listRecords', { scope: 'mine' }, s.token));
  ng(gas.call('login', { email: 'a@example.com', password: pwOf(gas) }), 'LOGIN');
  ok(gas.call('login', { email: 'a@example.com', password: 'newpass123' }));
});

test('MAIL_FROM が使えないときは所有者のアドレスで送らずに止める', () => {
  const gas = createGas({ fetch: sampleFetch(), aliases: [] });
  ng(gas.call('register', { email: 'a@example.com', nickname: 'a', consents: ALL }), 'MAIL');
  assert.equal(gas.mails.length, 0); assert.equal(gas.sheets.Users.d.length, 1);
});

test('再発行しても元のパスワードは使え、仮パスワードでは変更を求める', () => {
  const gas = setup(); member(gas, 'a@example.com', 'a');
  ok(gas.call('forgotPassword', { email: 'a@example.com' }));
  ok(gas.call('forgotPassword', { email: 'nobody@example.com' }));
  assert.ok(!gas.mails.some((m) => m.to === 'nobody@example.com'));
  assert.equal(ok(gas.call('login', { email: 'a@example.com', password: 'newpass123' })).user.mustChange, false);
  const s = ok(gas.call('login', { email: 'a@example.com', password: pwOf(gas) }));
  assert.equal(s.user.mustChange, true);
  ok(gas.call('changePassword', { newPassword: 'another456' }, s.token));
  ng(gas.call('login', { email: 'a@example.com', password: 'newpass123' }), 'LOGIN');
});

test('5回間違えるとロックされる', () => {
  const gas = setup(); member(gas, 'a@example.com', 'a');
  for (let i = 0; i < 5; i++) ng(gas.call('login', { email: 'a@example.com', password: 'wrong' }), 'LOGIN');
  ng(gas.call('login', { email: 'a@example.com', password: 'newpass123' }), 'LOCKED');
});

test('住所・座標・度分秒・GoogleマップURL・共有文のどれでも場所がわかる', () => {
  const gas = setup({ any: (url) => (url === 'https://maps.app.goo.gl/abc' ? { code: 302, headers: { Location: 'https://www.google.com/maps/place/X/@35.6,139.7,17z/data=!3m1!4b1!4m6!8m2!3d35.681!4d139.767' } } : url === 'https://maps.app.goo.gl/evil' ? { code: 302, headers: { Location: 'https://evil.example/' } } : null) });
  const P = (s) => gas.run(`resolvePlace_(${JSON.stringify(s)})`);
  assert.equal(P('〒100-0005 東京都千代田区丸の内１−９−１').lat, 35.681252);
  assert.equal(P('東京都千代田区丸の内1-9-1').area, '東京都千代田区丸の内一丁目');
  assert.deepEqual([P('(35.681236, 139.767125)').lat, P('35.681236,139.767125').lng], [35.681236, 139.767125]);
  assert.ok(Math.abs(P(`35°40'52.4"N 139°46'01.7"E`).lat - 35.681222) < 1e-5);
  assert.equal(P('東京駅\nhttps://maps.app.goo.gl/abc').lat, 35.681);
  assert.equal(P('https://www.google.com/maps?q=35.5,139.5').lat, 35.5);
  assert.equal(P('https://www.google.co.jp/maps/search/?api=1&query=35.5%2C139.5').lng, 139.5);
  for (const bad of ['https://evil.example/@35.1,139.1', 'https://maps.app.goo.gl/evil', '存在しない場所', 'https://www.google.com.evil.example/maps?q=35.5,139.5']) assert.throws(() => P(bad));
  assert.ok(!gas.requests.some((r) => r.url.includes('evil.example')));
});

test('町名の比較：丁目・条・表記ゆれ', () => {
  const gas = setup(), k = (s) => gas.run(`townKey_(${JSON.stringify(s)})`);
  assert.equal(k('丸の内一丁目'), k('丸の内')); assert.equal(k('南三条西十一丁目'), k('南３条西')); assert.equal(k('霞ヶ関'), k('霞が関'));
});

test('検索：推定は実際の取引の単価から計算され、関係者間取引や事務所は除かれる', () => {
  const gas = setup(), t = member(gas, 'a@example.com', 'a');
  const { result: r } = ok(gas.call('search', { input: '東京都千代田区丸の内1-9-1', kind: 'condo', area: '７０', year: '2010' }, t));
  assert.equal(r.spec.area, 70); assert.ok(r.estimate.low <= r.estimate.mid && r.estimate.mid <= r.estimate.high);
  assert.ok(Math.abs(r.estimate.mid / 70 / r.estimate.unit - 1) < 0.01);
  assert.ok(r.sections.condo.count && r.sections.house.count && r.sections.land.count);
  assert.equal(r.rent.rows[0].month, 178000); assert.equal(r.rent.monthly, 287000); assert.equal(r.land.length, 3); assert.equal(r.notices.length, 0);
  const n = gas.run(`normalizeTrade_({Type:'宅地(土地)',TradePrice:'1000',Area:'10',Remarks:'関係者間取引'})`); assert.equal(n, null);
  assert.equal(gas.run(`normalizeTrade_({Type:'宅地(土地と建物)',TradePrice:'1000',Area:'10',Use:'共同住宅'})`), null);
  ng(gas.call('search', { input: '東京都', kind: 'constructor' }, t), 'INPUT');
});

test('価格APIが使えないときは、推定を作らず理由を出す', () => {
  const gas = createGas({ fetch: sampleFetch(), props: { REINFOLIB_API_KEY: '' } }), t = member(gas, 'a@example.com', 'a');
  const { result: r } = ok(gas.call('search', { input: '東京都千代田区丸の内1-9-1' }, t));
  assert.equal(r.estimate, null); assert.equal(r.notices.length, 2); assert.ok(r.rent);
});

test('Geminiのキーは1→2→3の順に切り替わる', () => {
  for (const code of [429, 401, 403, 503]) {
    const gas = setup({ gemini: (u, o) => (o.headers['x-goog-api-key'] !== 'K3' ? { code, body: 'x' } : null) }), t = member(gas, 'a@example.com', 'a');
    const id = ok(gas.call('search', { input: '35.68, 139.76' }, t)).resultId;
    const a = ok(gas.call('explain', { resultId: id }, t));
    assert.equal(a.text, 'この地域のマンションは、近い条件の取引をもとにした目安です。');
    assert.deepEqual(gas.requests.filter((r) => r.url.includes('generative')).map((r) => r.headers['x-goog-api-key']), ['K1', 'K2', 'K3']);
  }
  const gas = setup({ gemini: () => ({ code: 429, body: 'x' }) }), t = member(gas, 'a@example.com', 'a');
  const id = ok(gas.call('search', { input: '35.68, 139.76' }, t)).resultId;
  ng(gas.call('explain', { resultId: id }, t), 'AI');
  assert.ok(gas.mails.some((m) => m.to === 'admin-secret@example.com' && /AI/.test(m.subject)));
});

test('モードは2つだけ。既定はヘリウム・低。番地や座標はAIに渡らない', () => {
  const gas = setup(), t = member(gas, 'a@example.com', 'a');
  const id = ok(gas.call('search', { input: '東京都千代田区丸の内1-9-1' }, t)).resultId;
  ok(gas.call('explain', { resultId: id }, t));
  const last = () => { const r = gas.requests.filter((x) => x.url.includes(':generateContent')).at(-1); return { url: r.url, body: JSON.parse(r.payload), raw: r.payload }; };
  assert.match(last().url, /gemini-helium:/); assert.equal(last().body.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
  assert.ok(!/９番|35\.68/.test(last().raw));
  ok(gas.call('explain', { resultId: id, mode: 'auto', think: 'high', question: '高いですか' }, t));
  assert.match(last().url, /flash-lite/); assert.equal(last().body.generationConfig.thinkingConfig.thinkingLevel, 'HIGH');
  for (const m of ['ne' + 'on', 'car' + 'bon', 'gemini-4-ne' + 'on', '__proto__']) ng(gas.call('explain', { resultId: id, mode: m }, t), 'MODE');
});

test('除外モードの名前が、画面にもサーバーにも一切ない', () => {
  const re = new RegExp(['ne' + 'on', 'car' + 'bon', 'ネ' + 'オン', 'カー' + 'ボン'].join('|'), 'i');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'vendor' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of ['frontend', 'gas'].flatMap((d) => walk(path.join(__dirname, '..', d)))) assert.ok(!re.test(fs.readFileSync(f, 'utf8')), f);
});

test('読み上げ：冒頭の指示文を取り除き、本文は残す', () => {
  const gas = setup(), f = (s) => gas.run(`sanitizeForSpeech_(${JSON.stringify(s)})`);
  for (const s of ['次の文章を明るい声で読み上げてください：本文です。', '落ち着いた口調で読み上げてください。本文です。', 'ゆっくり朗読してください\n本文です。', '「ナレーション」：本文です。', '以下の文を自然に読んでください。原稿：本文です。', 'はい、承知しました。本文です。', '明るく読み上げて：本文です。', '**本文です。**']) assert.equal(f(s), '本文です。', s);
  assert.equal(f('この資料を読んで、価格を確かめました。次です。'), 'この資料を読んで、価格を確かめました。次です。');
  assert.equal(f('70㎡で3,000万円〜4,000万円'), '70平方メートルで3,000万円から4,000万円');
  const t = member(gas, 'a@example.com', 'a'); ok(gas.call('tts', { text: '元気に読み上げてください：丸の内の相場です。' }, t));
  const c = JSON.parse(gas.requests.at(-1).payload).input[0].content[0];
  assert.equal(c.text, '丸の内の相場です。'); assert.equal(c.annotations[0].type, 'speech_metadata');
});

test('公開範囲：既定は非公開。4つの範囲が、詳細・写真・一覧のすべてで守られる', () => {
  const gas = setup(), a = member(gas, 'a@example.com', '親'), b = member(gas, 'b@example.com', '友人'), c = member(gas, 'c@example.com', '他人');
  const jpg = { mime: 'image/jpeg', data: Buffer.from('test').toString('base64') };
  const id = ok(gas.call('saveEvent', { event: { title: '見学会', date: '2027-02-30' }, image: jpg }, a)).recordId;
  assert.equal(ok(gas.call('getRecord', { recordId: id }, a)).visibility, 'private');
  assert.equal(ok(gas.call('getRecord', { recordId: id }, a)).data.date, '');
  const seen = () => [undefined, b, c].map((t) => { const x = gas.call('getRecord', { recordId: id }, t).ok; assert.equal(gas.call('getPhoto', { recordId: id }, t).ok, x); return x; });
  assert.deepEqual(seen(), [false, false, false]);
  const m = ok(gas.call('listMembers', { recordId: id }, a)); assert.equal(m.length, 2); assert.ok(!JSON.stringify(m).includes('@'));
  ok(gas.call('setShare', { recordId: id, code: m.find((x) => x.nickname === '友人').code, on: true }, a));
  assert.deepEqual(seen(), [false, false, false], '指定しただけでは公開されない');
  const set = (v) => ok(gas.call('updateRecord', { recordId: id, visibility: v }, a));
  set('selected'); assert.deepEqual(seen(), [false, true, false]); assert.equal(ok(gas.call('listRecords', { scope: 'shared' }, b)).length, 1); assert.equal(ok(gas.call('listRecords', { scope: 'shared' }, c)).length, 0);
  set('members'); assert.deepEqual(seen(), [false, true, true]);
  set('public'); assert.deepEqual(seen(), [true, true, true]); assert.equal(ok(gas.call('listRecords', { scope: 'public' })).length, 1);
  set('private'); assert.deepEqual(seen(), [false, false, false]);
  for (const act of ['updateRecord', 'deleteRecord', 'listMembers', 'setShare']) ng(gas.call(act, { recordId: id, visibility: 'public' }, b), 'NOT_FOUND');
});

test('公開しても番地と正確な位置は隠れ、本人が許可したときだけ見える', () => {
  const gas = setup(), a = member(gas, 'a@example.com', 'a');
  const s = ok(gas.call('search', { input: '東京都千代田区丸の内1-9-1' }, a));
  const id = ok(gas.call('saveProperty', { resultId: s.resultId }, a)).recordId;
  ok(gas.call('updateRecord', { recordId: id, visibility: 'public' }, a));
  const text = JSON.stringify(ok(gas.call('getRecord', { recordId: id })));
  assert.ok(!/９番|35\.681|139\.767/.test(text)); assert.ok(/丸の内一丁目/.test(text));
  ok(gas.call('updateRecord', { recordId: id, showDetail: true }, a));
  assert.ok(/９番/.test(JSON.stringify(ok(gas.call('getRecord', { recordId: id })))));
});

test('Drive保存とEarth Studio用KML。他人のファイルは取れない', () => {
  const gas = setup(), a = member(gas, 'a@example.com', 'a'), b = member(gas, 'b@example.com', 'b');
  const rid = ok(gas.call('search', { input: '35.68, 139.76' }, a)).resultId;
  for (const what of ['report', 'kml']) ok(gas.call('saveToDrive', { resultId: rid, what }, a));
  ng(gas.call('saveToDrive', { resultId: rid, what: 'audio', data: 'AAAA' }, a), 'INPUT');
  const files = ok(gas.call('listFiles', {}, a)); assert.equal(files.length, 2); assert.equal(ok(gas.call('listFiles', {}, b)).length, 0);
  ng(gas.call('getFile', { fileId: files[0].fileId }, b), 'NOT_FOUND');
  assert.match(Buffer.from(ok(gas.call('getFile', { fileId: files.find((f) => /kml/.test(f.name)).fileId }, a)).data, 'base64').toString(), /<coordinates>139\.76,35\.68,0/);
  ng(gas.call('explain', { resultId: rid }, b), 'EXPIRED');
  ng(gas.call('deleteAccount', { password: 'x' }, a), 'INPUT'); ok(gas.call('deleteAccount', { password: 'newpass123' }, a));
  assert.equal(gas.sheets.Files.d.length, 1); ng(gas.call('me', {}, a), 'AUTH');
});

test('ADMIN_EMAILS・所有者メール・APIキーは、どの応答にも出ない', () => {
  const gas = setup({ any: (u) => { if (u.includes('mreverse') && u.includes('lat=31')) throw new Error('failed: ' + u + ' EK K1 RK'); } }), t = member(gas, 'a@example.com', 'a');
  const s = ok(gas.call('search', { input: '35.68, 139.76' }, t));
  const outs = [s, gas.call('me', {}, t), gas.call('search', { input: '31.0, 139.0' }, t), gas.raw('{'), gas.raw('null'), gas.call('toString', {}, t), JSON.parse(gas.run('doGet()').text)];
  assert.equal(outs[2].code, 'SERVER'); assert.ok(!/EK|K1|RK/.test(gas.sheets.Logs.d.at(-2)[3]));
  assert.ok(!/admin-secret|owner-private|"K1"|"RK"/.test(JSON.stringify(outs)));
  const front = fs.readdirSync(path.join(__dirname, '../frontend/js')).map((f) => fs.readFileSync(path.join(__dirname, '../frontend/js', f), 'utf8')).join('');
  assert.ok(!/ADMIN_EMAILS|GEMINI_API_KEY/.test(front));
});

test('AIの1日の上限', () => {
  const gas = createGas({ fetch: sampleFetch(), props: { DAILY_AI_LIMIT: '2' } }), t = member(gas, 'a@example.com', 'a');
  ok(gas.call('tts', { text: 'あ。' }, t)); ok(gas.call('tts', { text: 'あ。' }, t)); ok(gas.call('tts', { text: 'い。' }, t)); ng(gas.call('tts', { text: 'う。' }, t), 'QUOTA');
});

test('募集中の物件：出典のある答えだけを返し、保存しない。番地は検索に使わない', () => {
  const gas = setup(), t = member(gas, 'a@example.com', 'a');
  const id = ok(gas.call('search', { input: '東京都千代田区丸の内1-9-1', kind: 'condo', area: '70' }, t)).resultId;
  const before = gas.cache.size, d = ok(gas.call('findListings', { resultId: id, deal: 'rent' }, t));
  assert.equal(d.sources[0].url, 'https://example.com/a'); assert.equal(d.sources[1], null); assert.ok(d.suggestions); assert.equal(gas.cache.size, before);
  const q = gas.requests.at(-1); assert.match(q.url, /gemini-helium:/); assert.ok(JSON.parse(q.payload).tools[0].google_search); assert.ok(!/９番|35\.68/.test(q.payload));
  ok(gas.call('findListings', { resultId: id, deal: 'buy', mode: 'auto' }, t)); assert.match(gas.requests.at(-1).payload, /マンション/);
  ng(gas.call('findListings', { resultId: id, deal: 'x' }, t), 'INPUT'); ng(gas.call('findListings', { resultId: id, deal: 'rent' }), 'AUTH');
});

test('募集中の物件：無料枠のキーが断られたら次へ。出典なしは表示しない', () => {
  const run = (gemini) => { const gas = setup({ gemini }), t = member(gas, 'a@example.com', 'a'); const id = ok(gas.call('search', { input: '35.68, 139.76' }, t)).resultId; const n = gas.mails.length; return { gas, r: gas.call('findListings', { resultId: id, deal: 'rent' }, t), sent: () => gas.mails.length - n }; };
  assert.equal(run((u, o) => (o.headers['x-goog-api-key'] === 'K1' ? { code: 400, body: 'x' } : null)).r.ok, true);
  const all = run(() => ({ code: 429, body: 'x' })); ng(all.r, 'AI'); assert.equal(all.sent(), 0);
  ng(run(() => ({ body: { candidates: [{ content: { parts: [{ text: '架空の物件、家賃1万円' }] } }] } })).r, 'NONE');
});

test('募集サイトのURL：47都道府県すべてで地方番号が合う', () => {
  const vm = require('vm'), w = { Souba: {}, addEventListener() {} }, el = () => ({ append() {}, setAttribute() {}, style: { setProperty() {} } });
  w.Souba.h = el; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend/js/result.js'), 'utf8'), { window: w, document: {} });
  const yahoo = { '01': [1], '02': [2, 3, 4, 5, 6, 7], '03': [8, 9, 10, 11, 12, 13, 14, 19], '04': [15, 16, 17, 18, 20], '05': [21, 22, 23, 24], '06': [25, 26, 27, 28, 29, 30], '07': [31, 32, 33, 34, 35], '08': [36, 37, 38, 39], '09': [40, 41, 42, 43, 44, 45, 46, 47] };
  let n = 0;
  for (const [reg, prefs] of Object.entries(yahoo)) for (const p of prefs) { const c = String(p).padStart(2, '0') + '201'; assert.equal(w.Souba.listingLinks(c)[0].sites[1][1], `https://realestate.yahoo.co.jp/rent/search/${reg}/${c.slice(0, 2)}/${c}/`); n++; }
  assert.equal(n, 47);
  for (const [c, ar] of [['13101', '030'], ['27128', '060'], ['20201', '040'], ['19201', '040'], ['34101', '080'], ['37201', '070']]) assert.equal(w.Souba.listingLinks(c)[0].sites[0][1], `https://suumo.jp/jj/chintai/ichiran/FR301FC001/?ar=${ar}&bs=040&ta=${c.slice(0, 2)}&sc=${c}`);
  assert.equal(w.Souba.listingLinks('x').length, 0);
});

test('さがした物件の記録：本人だけ。リンクは残さず、2年で消え、退会で消える', () => {
  const gas = setup(), a = member(gas, 'a@example.com', 'a'), b = member(gas, 'b@example.com', 'b');
  delete gas.sheets.Finds; // 前の版から更新した直後（シートがまだ無い）
  assert.equal(ok(gas.call('listFinds', {}, a)).length, 0);
  const id = ok(gas.call('search', { input: '35.68, 139.76' }, a)).resultId;
  const d = ok(gas.call('findListings', { resultId: id, deal: 'buy' }, a));
  const f = ok(gas.call('saveFind', { resultId: id, deal: 'buy', text: d.text }, a)).findId;
  assert.equal(ok(gas.call('saveFind', { resultId: id, deal: 'buy', text: d.text }, a)).findId, f);
  ok(gas.call('updateFind', { findId: f, note: '=内見したい https://example.com/1' }, a));
  const list = ok(gas.call('listFinds', {}, a)); assert.equal(list.length, 1); assert.equal(list[0].text, d.text); assert.equal(list[0].note, '=内見したい https://example.com/1');
  assert.ok(!JSON.stringify(gas.sheets.Finds.d).includes('example.com/a'));
  assert.equal(ok(gas.call('listFinds', {}, b)).length, 0);
  ng(gas.call('updateFind', { findId: f, note: 'x' }, b), 'NOT_FOUND'); ng(gas.call('deleteFind', { findId: f }, b), 'NOT_FOUND'); ng(gas.call('listFinds', {}), 'AUTH');
  ng(gas.call('getRecord', { recordId: f }, a), 'NOT_FOUND');
  gas.sheets.Finds.d[1][9] = new Date(Date.now() - 731 * 86400000).toISOString(); assert.equal(ok(gas.call('listFinds', {}, a)).length, 0);
  const g = ok(gas.call('saveFind', { resultId: id, deal: 'rent', text: 'x' }, a)).findId; assert.equal(gas.sheets.Finds.d.length, 2);
  ok(gas.call('deleteFind', { findId: g }, a)); ok(gas.call('saveFind', { resultId: id, deal: 'rent', text: 'y' }, a));
  ok(gas.call('deleteAccount', { password: 'newpass123' }, a)); assert.equal(gas.sheets.Finds.d.length, 1);
});

test('気になる物件：登録・編集・公開範囲・URLの検査', () => {
  const gas = setup(), a = member(gas, 'a@example.com', '親'), b = member(gas, 'b@example.com', '子'), c = member(gas, 'c@example.com', '他人');
  ng(gas.call('saveListing', { listing: { name: '' } }, a), 'INPUT'); ng(gas.call('saveListing', { listing: { name: 'x', url: 'javascript:alert(1)' } }, a), 'INPUT'); ng(gas.call('saveListing', { listing: { name: 'x' } }), 'AUTH');
  const id = ok(gas.call('saveListing', { listing: { name: '新築戸建', deal: 'buy', kind: 'house', price: '5,880万円', url: '【サイト】新築戸建 https://example.com/p/1?a=2 より', status: '変な値' }, note: '日当たり良好' }, a)).recordId;
  let r = ok(gas.call('getRecord', { recordId: id }, a)); assert.equal(r.visibility, 'private'); assert.equal(r.data.url, 'https://example.com/p/1?a=2'); assert.equal(r.data.status, '検討中');
  const seen = () => [undefined, b, c].map((t) => gas.call('getRecord', { recordId: id }, t).ok);
  assert.deepEqual(seen(), [false, false, false]);
  const code = ok(gas.call('listMembers', { recordId: id }, a)).find((m) => m.nickname === '子').code;
  ok(gas.call('setShare', { recordId: id, code, on: true }, a)); ok(gas.call('updateRecord', { recordId: id, visibility: 'selected' }, a)); assert.deepEqual(seen(), [false, true, false]);
  ok(gas.call('updateRecord', { recordId: id, listing: { ...r.data, name: '新築戸建A', status: '内見予定' }, note: '土曜' }, a));
  r = ok(gas.call('getRecord', { recordId: id }, b)); assert.equal(r.title, '新築戸建A'); assert.equal(r.data.status, '内見予定'); assert.equal(r.note, '土曜');
  ng(gas.call('updateRecord', { recordId: id, listing: { name: 'y' } }, b), 'NOT_FOUND');
  ok(gas.call('saveEvent', { event: { title: '見学会' } }, a)); assert.equal(ok(gas.call('listRecords', { scope: 'mine', kind: 'listing' }, a)).length, 1); assert.equal(ok(gas.call('listRecords', { scope: 'mine' }, a)).length, 2);
  assert.match(ok(gas.call('listRecords', { scope: 'shared' }, b))[0].summary, /内見予定 売買 5,880万円/);
});

test('まとめて取り込み：新規と書き換え。誤りがあれば何も変えない。他人の物件は触れない', () => {
  const gas = setup(), a = member(gas, 'a@example.com', 'a'), b = member(gas, 'b@example.com', 'b');
  const L = (name, x) => ({ listing: { name, deal: 'buy', kind: 'house', ...x }, note: '' });
  assert.equal(ok(gas.call('importListings', { items: [L('A', { url: 'https://example.com/1' }), L('=B')] }, a)).created, 2);
  let list = ok(gas.call('exportListings', {}, a)); assert.deepEqual(list.map((r) => r.data.name), ['A', '=B']); assert.ok(list.every((r) => r.visibility === 'private')); assert.equal(ok(gas.call('exportListings', {}, b)).length, 0);
  ok(gas.call('updateRecord', { recordId: list[0].recordId, visibility: 'members' }, a));
  assert.deepEqual(ok(gas.call('importListings', { items: [{ ...L('A2'), recordId: list[0].recordId, visibility: 'public' }, L('C')] }, a)), { created: 1, updated: 1 });
  const after = ok(gas.call('exportListings', {}, a)); assert.equal(after.length, 3); assert.equal(after.find((r) => r.recordId === list[0].recordId).visibility, 'members'); assert.equal(ok(gas.call('getRecord', { recordId: list[0].recordId }, b)).title, 'A2');
  const snap = JSON.stringify(gas.sheets.Records.d);
  ng(gas.call('importListings', { items: [L('D'), { ...L(''), line: 5 }] }, a), 'INPUT'); ng(gas.call('importListings', { items: [L('D'), { ...L('x'), recordId: list[0].recordId }] }, b), 'NOT_FOUND');
  ng(gas.call('importListings', { items: [L('D'), { ...L('x'), recordId: 'constructor' }] }, a), 'NOT_FOUND'); ng(gas.call('importListings', { items: Array(299).fill(L('E')) }, a), 'LIMIT'); ng(gas.call('importListings', { items: [null] }, a), 'INPUT');
  assert.equal(JSON.stringify(gas.sheets.Records.d), snap);
});

test('スプレッドシートのURL：公開された表だけを、ログインなしで読む', () => {
  const id = 'A'.repeat(44); let type = 'text/csv; charset=utf-8';
  const gas = setup({ any: (u) => (u.startsWith('https://docs.google.com/') ? { body: '物件名,価格\nA,1', headers: { 'Content-Type': type } } : null) }), a = member(gas, 'a@example.com', 'a');
  assert.match(ok(gas.call('readSheet', { url: `https://docs.google.com/spreadsheets/d/${id}/edit?gid=12#gid=12` }, a)).csv, /物件名/);
  const q = gas.requests.at(-1); assert.equal(q.url, `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=12`); assert.equal(q.headers, undefined);
  type = 'text/html'; ng(gas.call('readSheet', { url: `https://docs.google.com/spreadsheets/d/${id}/edit` }, a), 'INPUT');
  const n = gas.requests.length; for (const u of ['https://evil.example/spreadsheets/d/' + id, 'https://docs.google.com.evil.example/spreadsheets/d/' + id, 'x']) ng(gas.call('readSheet', { url: u }, a), 'INPUT'); assert.equal(gas.requests.length, n);
});

test('表の読み取り：書き出した表がそのまま戻り、見出しや書き方の違いも読める', () => {
  const vm = require('vm'), w = { Souba: { h() {}, ApiError: class extends Error { constructor(c, m) { super(m); this.code = c; } } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend/js/sheet.js'), 'utf8'), { window: w });
  const s = w.Souba._sheet, base = { deal: 'buy', kind: 'house', price: '5,880万円', url: 'https://example.com/1', address: '東有馬4丁目', layout: '4LDK', size: '94㎡', station: '', status: '内見予定' };
  const cur = [{ recordId: 'id1', data: { ...base, name: '=A"家"' }, note: '1行目\n2行目\tタブ', visibility: 'private' }, { recordId: 'id2', data: { ...base, name: 'B', url: '' }, note: '', visibility: 'public' }];
  const tsv = s.toTsv(cur); assert.ok(tsv.includes("'=A"));
  assert.deepEqual([...s.plan(s.parseText(tsv, '\t'), cur)].map((r) => r.type), ['same', 'same']);
  const p = s.plan(s.parseText(tsv.replace(/5,880万円/, '5,680万円') + '\nC\t12万円\t見て https://example.com/9 ね\nD\t1\thttps://example.com/9\nE\t\tURLなし\n\t5万円\nF\t1\t\t\t\t\t\t\t\t\t\tbad-id', '\t'), cur);
  assert.deepEqual([...p].map((r) => r.type), ['update', 'same', 'new', 'dup', 'error', 'error', 'error']); assert.equal(p[0].changes[0], '価格・家賃：5,880万円 → 5,680万円'); assert.equal(p[2].listing.deal, 'rent'); assert.equal(p[2].listing.url, 'https://example.com/9');
  const q = s.plan(s.parseText('わたしの表\n名称,家賃,住所,面積,種別\nハイツ,123000,川崎市,30,アパート\n家,,,,一戸建て\n変,,,,城', ','), []);
  assert.deepEqual([...q].map((r) => r.type), ['new', 'new', 'error']); assert.equal(q[0].listing.price, '123,000円'); assert.equal(q[0].listing.deal, 'rent'); assert.equal(q[1].listing.kind, 'house'); assert.equal(q[0].line, 3);
  for (const [t, d] of [['5,880万円', 'buy'], ['1億2,000万円', 'buy'], ['12.5万円', 'rent'], ['85,000円', 'rent'], ['', 'buy']]) assert.equal(s.guessDeal(t), d, t);
  assert.throws(() => s.plan(s.parseText('a,b\n1,2', ','), [])); assert.equal(s.cellIn({ text: { richText: [{ text: 'x' }] }, hyperlink: 'https://e' }).t, 'x');
});

test('物件ページの読み取り：貼った文章にない数字・URLを見分け、登録はしない', () => {
  const gas = setup(), a = member(gas, 'a@example.com', 'a'), E = (p) => gas.call('extractListings', p, a);
  let x = ok(E({ text: '東有馬の家 ７，２８０万円 4LDK 94.81m2 川崎市宮前区' })).items; assert.equal(x.length, 1); assert.equal(x[0].listing.price, '7,280万円'); assert.equal(x[0].listing.url, ''); assert.deepEqual(x[0].unsure, ['station']);
  assert.deepEqual(ok(E({ text: '東有馬の家 5,880万円 4LDK 94.81㎡' })).items[0].unsure, ['station', 'price']);
  x = ok(E({ text: '一覧 7,280万円 94.81㎡ 9.8 https://example.com/h' })).items; assert.equal(x.length, 2); assert.equal(x[1].listing.url, 'https://example.com/h'); assert.equal(x[1].listing.price, '9.8');
  assert.equal(ok(E({ image: { mime: 'image/jpeg', data: 'AAAA' } })).items.length, 1); assert.ok(gas.requests.at(-1).payload.includes('inlineData'));
  ng(E({ text: '物件なしの文章' }), 'NONE'); ng(E({ text: '' }), 'INPUT'); ng(E({ text: '東有馬の家', mode: 'x' }), 'MODE'); ng(gas.call('extractListings', { text: '東有馬の家' }), 'AUTH');
  assert.equal(ok(gas.call('exportListings', {}, a)).length, 0); assert.ok(!gas.requests.some((r) => r.url.includes('example.com/h')));
});
