// config.js の見本です。実際に使われるのは config.js です。
// リポジトリの Variables に GAS_URL を登録すると、公開時にそちらの値が優先されます。
// ここに書いた値は誰でも見られます。APIキーや管理者メールは絶対に書かず、GASのスクリプトプロパティに入れてください。
window.APP_CONFIG = Object.freeze({
  GAS_URL: '',            // GASウェブアプリのURL（https://script.google.com/macros/s/…/exec）
  APP_VERSION: 'v1.5.1'   // ログイン画面に表示するバージョン
});
