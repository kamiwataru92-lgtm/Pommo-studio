# Pommo studio

ポモドーロなど、いろいろな勉強法で使えるタイマー。勉強した時間は [Kalender](https://github.com/kamiwataru92-lgtm/Kalender) の「勉強」タブに出ます。

- 勉強法：ポモドーロ、52/17、ウルトラディアン、フロータイム、タイムアタック、カスタム
- Kalender の授業を科目として選べ、今日のやること・予定も表示します（読むだけで、書き換えません）
- 記録は端末内に保存。Kalender と同じ Google アカウントでログインすると、端末間で同期します

- 通知：画面を消していても届きます（ログインが必要。iPhone はホーム画面に追加したアイコンから開く）

## 公開する

Settings → Pages → Branch を `main`、フォルダを `/ (root)` にして保存。
`https://kamiwataru92-lgtm.github.io/Pommo-studio/` で開けます。

## 通知サーバー

Supabase のプロジェクト `pommo-studio` で動いています（`supabase/`）。無料プランでは、しばらく使わないと止まることがあります。通知だけが届かなくなったら、Supabase のダッシュボードでプロジェクトを再開してください。

## 開発

ビルドは不要です。`npm test` で計算部分のテスト、`python3 -m http.server` で画面を確認できます。
設計は [docs/superpowers/specs](docs/superpowers/specs/2026-12-23-study-timer-design.md) にあります。

数字と英字の書体は Source Serif 4（SIL Open Font License、`fonts/LICENSE`）。
