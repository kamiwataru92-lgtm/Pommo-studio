# Pommo studio 実装計画

**Spec:** `../specs/2026-12-23-study-timer-design.md`
**Tech:** 素の HTML/CSS/ES modules、node --test、Playwright + Firebase エミュレータ（動作確認のみ）

## Review Focus
- スリープ復帰：終了時刻を大きく過ぎても、記録は予定時間どおり
- 再読み込み・2つのタブ：タイマーが続き、記録が二重にならない
- 日付をまたぐ勉強：開始日に記録
- オフライン／未ログインの記録：ログイン後に送られ、消えない
- Kalender のデータが壊れている・無い：タイマーは普通に動く

## Tasks
- [x] 1. `js/methods.js`（METHODS, getMethod, phaseMs, flowBreakMinutes）と `js/engine.js`（createState, start, pause, elapsed, remaining, isDue, finish）— `tests/engine.test.js`
- [x] 2. `js/records.js`（localDate, addSession, removeSession, mergeCloud, summarize, lastDays, formatMinutes, readKalender）— `tests/records.test.js`
- [x] 3. 画面：`index.html` `style.css` `js/app.js` `js/alerts.js` `js/tick-worker.js`
- [x] 4. 同期：`js/sync.js` `js/firebase-config.js`
- [x] 5. オフライン：`sw.js` `manifest.webmanifest` アイコン
- [x] 6. Kalender の「勉強」タブ（別リポジトリ）
- [x] 7. ブラウザで通し確認（単体・同期・Kalender 表示・スマホ幅・ダーク）
