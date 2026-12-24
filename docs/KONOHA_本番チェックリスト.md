# このはサーバー本番 — 作業チェックリスト

対象: 調整くん（`choseikun`）  
前提: リマインド用の定期実行は **既にある**  
テンプレ: リポジトリ直下の `.env.konoha.example`

---

## A. あなた（人間）がやること

### A1. 本番ドメイン（確定）
- 本番 URL: **https://schedule.araigarasu.com/**
- `NEXT_PUBLIC_APP_ORIGIN=https://schedule.araigarasu.com`
- `GOOGLE_OAUTH_REDIRECT_URI=https://schedule.araigarasu.com/api/oauth/calendar/callback`
- ひな形実値: リポジトリの `.env.konoha`（gitignore）→ サーバーでは `.env` にリネームして配置

### A2. Google Cloud Console（OAuth）
- [ ] 既存の OAuth クライアント（nittei で使っていたもの）を開く
- [ ] **承認済みのリダイレクト URI** に次を **追加**（旧 URI はそのままでも可）  
  `https://schedule.araigarasu.com/api/oauth/calendar/callback`
- [ ] 保存

※ 旧システムの戻り先は  
`https://（ドメイン）/oauth_calendar_return` またはローカル  
`http://localhost:8501/oauth_calendar_return`  
調整くんは **パスが違う**ので、Console への追加が必須です。

### A3. このはサーバーにファイルを置く（WinSCP）
- [ ] `choseikun` のコードを配置（`node_modules` / `.next` / `.env` は除外して転送 → サーバーで build）
- [ ] Firebase サービスアカウント JSON を安全な場所に配置
- [ ] `.env.konoha.example` を元に `.env`（または `.env.local`）を作成し、値を埋める  
  - Client ID / Secret / Maps / SMTP は **nittei の `.env` から流用**  
  - `CHOSEIKUN_USE_MOCK=false`  
  - `GOOGLE_APPLICATION_CREDENTIALS` = **サーバー上の JSON フルパス**  
  - `CRON_SECRET` = 定期実行側と同じ文字列

詳細: `docs/本番デプロイ_WinSCP手順と設定差分.txt`

### A4. サーバーでビルド・起動
- [ ] `npm install`
- [ ] `npm run build`
- [ ] `npm run start`（または pm2 等で常時起動）
- [ ] ブラウザで `https://（ドメイン）/api/health` → `ok: true`

### A5. リマインド定期実行の中身を合わせる
定期実行は「ある」とのことなので、次だけ確認:
- [ ] 叩いている URL が  
  `https://（本番ドメイン）/api/cron/reminders`  
  （または同等）になっている
- [ ] Header `Authorization: Bearer <CRON_SECRET>` が `.env` の `CRON_SECRET` と一致
- [ ] 毎時など、管理画面の「リマインド送信時刻」（既定 18時 JST）にヒットする頻度

手動テスト例:  
`https://（ドメイン）/api/cron/reminders?secret=（CRON_SECRET）&force=1`  
→ JSON の `sent` / `skipped` / `errors` を確認

### A6. 職人カレンダー再連携
リダイレクト URI が変わるため、必要なら:
- [ ] `/admin/workers` で各職人の **Calendar連携** をやり直す
- [ ] 顧客画面で住所を入れ、枠が出ることを確認

### A7. 通し確認（GO前）
- [ ] URL発行 → 予約 → 確認メール（スタッフ／顧客）
- [ ] カレンダーに予定が入る
- [ ] リマインド（`force=1` または翌日待ち）
- [ ] キャンセル／再調整

### A8. 旧 Streamlit（nittei）切り離し
- [ ] 切替日を決める
- [ ] 旧アプリの停止／誘導（調整くん URL へ）
- [ ] Firebase データは消さない

### A9. 後回し（合意済み）
- [ ] 管理画面ログイン認証（§8）— 他機能完了後

---

## B. AI側で済んでいる／用意したもの

| 内容 | 状態 |
|------|------|
| リマインドが SMTP のみ判定でスキップするバグ修正 | コード済（デプロイが必要） |
| `.env.konoha.example` | 作成済 |
| 本チェックリスト | 作成済 |
| Calendar 書込・予約メール・管理画面本体 | 実装済 |

---

## C. 迷ったら見る場所

| 知りたいこと | ファイル |
|--------------|----------|
| WinSCP で何を送るか | `docs/本番デプロイ_WinSCP手順と設定差分.txt` |
| Render との違い | 会話メモ／`docs/RENDER_ENV.md`（Render用。このはは SMTP＋タスクスケジューラ） |
| 環境変数の型 | `.env.konoha.example` |
