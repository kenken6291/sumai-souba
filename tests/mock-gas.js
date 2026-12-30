// GASの部品をNode上で再現し、Code.gs をそのまま動かすための模擬環境（外部には接続しない）
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), zlib = require('zlib');

function createGas(opt = {}) {
  const props = { SPREADSHEET_ID: '', MAIL_FROM: 'info@example.com', ADMIN_EMAILS: 'admin-secret@example.com', GEMINI_API_KEY_1: 'K1', GEMINI_API_KEY_2: 'K2', GEMINI_API_KEY_3: 'K3', REINFOLIB_API_KEY: 'RK', ESTAT_APP_ID: 'EK', APP_URL: 'https://example.github.io/sumai-souba/', ...opt.props };
  const mails = [], requests = [], cache = new Map(), drive = new Map(), sheets = {};
  const signed = (b) => [...b].map((x) => (x > 127 ? x - 256 : x));
  const buf = (b) => Buffer.from(Array.from(b, (x) => x & 255));
  const conv = (v) => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : typeof v === 'string' && v[0] === '=' ? '#FORMULA' : v);
  const mkSheet = () => {
    const d = [];
    return { d, getDataRange: () => ({ getValues: () => d.map((r) => [...r]) }), appendRow: (r) => { d.push(r.map(conv)); }, setFrozenRows() {}, getMaxRows: () => 1000, insertRowsAfter() {}, deleteRow: (n) => { d.splice(n - 1, 1); },
      getRange: (r, c) => ({ setValue: (v) => { d[r - 1][c - 1] = conv(v); }, setValues: (vs) => vs.forEach((row, i) => { d[r - 1 + i] = d[r - 1 + i] || []; row.forEach((v, j) => { d[r - 1 + i][c - 1 + j] = conv(v); }); }) }) };
  };
  const ss = { getId: () => 'SS', getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = mkSheet()) };
  const blob = (data, type, name) => { const b = Buffer.isBuffer(data) ? data : typeof data === 'string' ? Buffer.from(data) : buf(data); return { getBytes: () => signed(b), getDataAsString: () => b.toString('utf8'), getName: () => name, getContentType: () => type, _b: b }; };
  const folder = (id) => ({ getId: () => id, getFoldersByName: (n) => { const f = drive.get(id + '/' + n); return { hasNext: () => !!f, next: () => f }; }, createFolder: (n) => { const f = folder(id + '/' + n); drive.set(id + '/' + n, f); return f; }, createFile: (b) => { const fid = 'F' + drive.size; const f = { getId: () => fid, getBlob: () => b, trashed: false, setTrashed() { this.trashed = true; } }; drive.set(fid, f); return f; } });
  const response = (r) => { const raw = Buffer.isBuffer(r.body) ? r.body : Buffer.from(typeof r.body === 'string' ? r.body : JSON.stringify(r.body || {})); return { getResponseCode: () => r.code || 200, getContent: () => signed(raw), getContentText: () => raw.toString('utf8'), getHeaders: () => r.headers || {} }; };
  const fetchOne = (url, o = {}) => { requests.push({ url, ...o }); return response(opt.fetch(url, o, requests)); };
  const g = {
    console: { log() {}, warn() {}, error() {}, ...(opt.debug ? console : {}) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => { if (v.length > 100000) throw new Error('too large'); cache.set(k, v); }, putAll: (m) => Object.entries(m).forEach(([k, v]) => { if (v.length > 100000) throw new Error('too large'); cache.set(k, v); }), getAll: (ks) => Object.fromEntries(ks.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (g._locked) throw new Error('二重ロック'); g._locked = true; return true; }, releaseLock: () => { g._locked = false; } }) },
    SpreadsheetApp: { openById: () => ss, create: () => ss, flush() {} },
    DriveApp: { createFolder: (n) => { const f = folder(n); drive.set(n, f); return f; }, getFolderById: (id) => drive.get(id), getFileById: (id) => drive.get(id) },
    GmailApp: { getAliases: () => opt.aliases || ['info@example.com'], sendEmail: (to, subject, body, o) => mails.push({ to, subject, body, ...o }) },
    MailApp: { getRemainingDailyQuota: () => 100 }, Session: { getEffectiveUser: () => ({ getEmail: () => 'owner-private@gmail.com' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => ({ text: t }) }) },
    UrlFetchApp: { fetch: fetchOne, fetchAll: (rs) => rs.map((r) => fetchOne(r.url, r)) },
    Utilities: {
      getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      computeDigest: (a, s) => signed(crypto.createHash('sha256').update(s, 'utf8').digest()), computeHmacSha256Signature: (v, k) => signed(crypto.createHmac('sha256', k).update(v, 'utf8').digest()),
      base64Encode: (b) => buf(b).toString('base64'), base64Decode: (s) => signed(Buffer.from(s, 'base64')), newBlob: blob, gzip: (b) => blob(zlib.gzipSync(b._b)), ungzip: (b) => blob(zlib.gunzipSync(b._b)),
      formatDate: (d, tz, f) => { const p = new Date(d.getTime() + 9 * 3600000).toISOString(); return f === 'yyyy' ? p.slice(0, 4) : f === 'yyyy-MM-dd' ? p.slice(0, 10) : p.slice(0, 16).replace(/[-:]/g, '').replace('T', '_'); }
    }
  };
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas/Code.gs'), 'utf8'), g);
  vm.runInContext('setup()', g);
  const raw = (body) => JSON.parse(vm.runInContext('doPost', g)({ postData: { contents: body } }).text);
  return { g, props, mails, requests, cache, drive, sheets, raw, call: (action, params, token) => raw(JSON.stringify({ action, params, token })), run: (code) => vm.runInContext(code, g) };
}

/* ---- 見本データ（架空の取引） ---- */
function sampleTrades(year) {
  const out = [], towns = ['丸の内', '神田神保町', '九段南'];
  let s = year;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 90; i++) {
    const town = towns[i % 3], area = 30 + Math.round(rnd() * 12) * 5, y = 1985 + Math.floor(rnd() * 38), base = { DistrictName: town, Region: '住宅地', Period: `${year}年第${1 + (i % 4)}四半期`, Remarks: '', PriceCategory: i % 2 ? '不動産取引価格情報' : '成約価格情報' };
    out.push({ ...base, Region: '', Type: '中古マンション等', TradePrice: String(Math.round(area * (900000 + (y - 1985) * 25000) * (0.85 + rnd() * 0.3) / 1e5) * 1e5), Area: String(area), BuildingYear: y + '年', FloorPlan: '２ＬＤＫ', Structure: 'ＲＣ', Use: '住宅' });
    const la = 60 + Math.round(rnd() * 100);
    out.push({ ...base, Type: '宅地(土地と建物)', TradePrice: String(Math.round(la * 1100000 * (0.7 + rnd() * 0.6) / 1e5) * 1e5), Area: String(la), TotalFloorArea: String(Math.round(la * 1.3)), BuildingYear: y + '年', Structure: '木造', Use: i % 5 ? '住宅' : '事務所、店舗' });
    out.push({ ...base, Type: '宅地(土地)', TradePrice: String(Math.round(la * 1300000 * (0.8 + rnd() * 0.4) / 1e5) * 1e5), Area: String(la), Remarks: i % 7 ? '' : '関係者間取引' });
  }
  return out;
}
const estat = (month) => ({ GET_STATS_DATA: { RESULT: { STATUS: 0 }, STATISTICAL_DATA: {
  CLASS_INF: { CLASS_OBJ: [{ '@id': 'tab', CLASS: { '@code': '1', '@name': '家賃' } }, { '@id': 'cat01', CLASS: [{ '@code': '0', '@name': '総数' }, { '@code': '3', '@name': '民営借家' }] }, { '@id': 'cat02', CLASS: [{ '@code': '1', '@name': '家賃０円を含む' }, { '@code': '2', '@name': '家賃０円を含まない' }] }, { '@id': 'area', CLASS: [] }] },
  DATA_INF: { VALUE: [['00000', 60000, 1450], ['13000', 95000, 2700], ['13101', 178000, 4100]].flatMap(([a, m, u]) => [{ '@cat01': '3', '@cat02': '1', '@area': a, $: '1' }, { '@cat01': '0', '@cat02': '2', '@area': a, $: '2' }, { '@cat01': '3', '@cat02': '2', '@area': a, $: String(month ? m : u) }]) } } } });
function wav(seconds = 0.2) { const n = Math.round(24000 * seconds) * 2, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; }

/** 各外部APIの応答を、公式の説明にある形で返す。gemini は差し替え可能 */
function sampleFetch(over = {}) {
  return (url, o) => {
    if (over.any) { const r = over.any(url, o); if (r) return r; }
    if (url.startsWith('https://msearch.gsi.go.jp/')) { const q = decodeURIComponent(url.split('q=')[1]); return { body: /存在しない/.test(q) ? [] : [{ geometry: { coordinates: [135.0, 35.0], type: 'Point' }, properties: { title: '京都府福知山市丸の内' } }, { geometry: { coordinates: [139.767242, 35.681252], type: 'Point' }, properties: { title: '東京都千代田区丸の内一丁目９番' } }] }; }
    if (url.startsWith('https://mreversegeocoder.gsi.go.jp/')) return { body: /lat=30\b/.test(url) ? {} : { results: { muniCd: '13101', lv01Nm: '丸の内一丁目' } } };
    if (url.endsWith('/muni.js')) return { body: `GSI.MUNI_ARRAY["1101"] = '1,北海道,1101,札幌市　中央区';\nGSI.MUNI_ARRAY["13101"] = '13,東京都,13101,千代田区';` };
    if (url.includes('XIT001')) { const y = Number(url.match(/year=(\d+)/)[1]); return { body: require('zlib').gzipSync(JSON.stringify({ status: 'OK', data: sampleTrades(y) })) }; }
    if (url.includes('XPT002')) return { body: { type: 'FeatureCollection', features: [0, 1, 2].map((i) => ({ geometry: { type: 'Point', coordinates: [139.765 + i / 500, 35.68 + i / 600] }, properties: { standard_lot_number_ja: `千代田5-${i + 1}`, land_price_type: 0, u_current_years_price_ja: '3,100,000(円/㎡)', year_on_year_change_rate: '7.6', use_category_name_ja: '5,商業地', target_year_name_ja: '令和8年1月1日' } })) } };
    if (url.includes('api.e-stat.go.jp')) return { body: estat(url.includes('0004021479')) };
    if (url.includes('generativelanguage')) {
      if (over.gemini) { const r = over.gemini(url, o); if (r) return r; }
      if (url.endsWith('/interactions')) return { body: { steps: [{ type: 'model_output', content: [{ type: 'audio', data: wav().toString('base64') }] }] } };
      const b = JSON.parse(o.payload);
      if (b.tools) {
        const t = '丸の内レジデンス、家賃25万円、1LDK、45㎡、東京駅 徒歩6分\n神田ハイツ、家賃18万円、1K、28㎡、神田駅 徒歩4分', end = (s) => Buffer.byteLength(t.slice(0, t.indexOf(s) + s.length));
        return { body: { candidates: [{ content: { parts: [{ text: t }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.com/a', title: 'example.com' } }, { web: { uri: 'javascript:alert(1)', title: 'x' } }, { web: { uri: 'https://example.org/b', title: 'example.org' } }], groundingSupports: [{ segment: { endIndex: end('徒歩6分') }, groundingChunkIndices: [0, 1] }, { segment: { startIndex: 5, endIndex: end('徒歩4分') }, groundingChunkIndices: [2] }], searchEntryPoint: { renderedContent: '<div>Google: 丸の内 賃貸</div>' } } }] } };
      }
      if (/不動産の物件ページ/.test(b.systemInstruction.parts[0].text)) {
        const src = JSON.stringify(b.contents), one = { name: '東有馬の家', price: '7,280万円', deal: 'buy', kind: 'house', address: '川崎市宮前区東有馬4丁目', layout: '4LDK', size: '94.81㎡', station: '北山田駅 徒歩19分', url: 'https://made-up.example/', note: '2026年築', unsure: ['station', 'x'] };
        const list = /物件なし/.test(src) ? [] : /一覧/.test(src) ? [one, { name: '宮前ハイツ', price: 9.8, deal: 'rent', kind: 'condo', url: 'https://example.com/h', address: null }, {}] : [one];
        return { body: { candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(list) + '\n```' }] } }] } };
      }
      const text = b.generationConfig.responseMimeType ? JSON.stringify({ title: '現地見学会', date: '2027-01-16', startTime: '10:00', endTime: '16:00', place: '千代田区丸の内', memo: '予約不要', unsure: ['date'] }) : '**この地域**のマンションは、近い条件の取引をもとにした目安です。';
      return { body: { candidates: [{ content: { parts: [{ text: '考え中', thought: true }, { text }] } }] } };
    }
    throw new Error('想定外の接続先 ' + url);
  };
}
module.exports = { createGas, sampleFetch, wav };
