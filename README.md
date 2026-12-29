# すまいの相場帳

日本の住所、またはGoogleマップの位置・リンクを貼ると、不動産の推定価格と、周辺の賃貸・戸建・マンション・土地の相場を表示するWebアプリです。

- 画面：GitHub Pages（`frontend/`）
- サーバー：Google Apps Script（`gas/`）＋スプレッドシート＋Google Drive
- 価格：国土交通省 不動産情報ライブラリ ／ 家賃：総務省 令和5年住宅・土地統計調査（e-Stat）
- AI：Gemini（解説・写真の読み取り・読み上げ）。**価格の計算には使いません**

| 文書 | 内容 |
|---|---|
| [docs/01_設計.md](docs/01_設計.md) | ディレクトリ構成、設計方針、シート設計、API一覧 |
| [docs/02_デプロイ手順.md](docs/02_デプロイ手順.md) | GASとGitHubの設定、公開、更新、困ったとき |

手元で試す：`node tests/dev-server.js`（架空のデータで動きます）／テスト：`node --test tests/*.test.js`
