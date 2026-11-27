# 部署指南（DEPLOY）

本文為管理者的操作手冊，依序完成即可上線「免後端版」（GitHub Pages + 加密 API key）。架構與安全取捨請先閱讀 [README.md](README.md)。

> 除非另有說明，所有 PowerShell 指令皆在專案根目錄執行。

## 1. 前置條件

- GitHub 帳號：已設定為 `moved-brian`，且已安裝並登入 `gh` CLI。repo 為 <https://github.com/moved-brian/medical-note-reviewer>，GitHub Pages 已指向 `main` 分支的 `/docs`。
- Anthropic Console 帳號，且 Max 方案每月會發放 API 促銷額度（USD 100）。
- Git。可先確認登入狀態：

```powershell
gh auth status
```

## 2. 在 Console 建立 API key

1. 登入 Anthropic Console → **Get API key** → **Create Key**，命名例如 `medical-note-reviewer`，複製金鑰（只顯示一次）。
2. 到 **Billing** 確認：Promotional credits 有每月 USD 100，**購買餘額為 0、auto-reload 為 OFF**。
3. 記下 credit 的 **Date granted**（預設 26 日）；若不同，請修改 `docs/config.js` 的 `BUDGET_RESET_DAY`。

> **警告：永遠不要開啟 auto-reload，也不要購買 credits。** 免後端版的 key 可被知道密碼者取出，額度用完 API 會自動拒絕，這是唯一能保證不被刷卡的硬上限。

## 3. 產生密文

1. 開啟 `https://moved-brian.github.io/medical-note-reviewer/setup.html`（或直接以瀏覽器開啟本機檔案 `docs\setup.html`）。此工具完全在瀏覽器內執行，不傳送任何資料。
2. 貼上 API key，並輸入**至少 16 字、隨機**的共用密碼（輸入兩次）。
3. 按「產生」，再按「複製輸出」。

## 4. 寫入 secret.js 並推送

1. 以記事本開啟 `docs\secret.js`，**整個內容取代**為剛才複製的輸出後存檔：

```powershell
notepad docs\secret.js
```

2. 加入變更：

```powershell
git add docs/secret.js
```

3. 提交：

```powershell
git commit -m "Add encrypted API key"
```

4. 推送：

```powershell
git push
```

## 5. 驗證與通知同事

1. 等約 1 分鐘讓 GitHub Pages 重新發布，開啟 <https://moved-brian.github.io/medical-note-reviewer/>。
2. 貼入 `samples\sample-note.md` 的內容（已去識別化），按送出，在詢問時輸入密碼；能看到結果串流即成功。
3. 通知同事：**口頭或當面**告知網址與密碼，不要寫在 email、群組或 repo。同事只有在自己的電腦上才勾選「記住」。

## 6. 日常維運

### 更換密碼或金鑰

重複第 3、4 步：用新密碼（或新 key）重新產生並取代 `docs/secret.js`，commit 並 push。已記住舊密碼的瀏覽器會提示「無法解開目前的金鑰，請重新輸入」。

### 撤銷外洩的金鑰

**換密碼無法讓已經取出 key 的人失效。** 懷疑外洩時：

1. 在 Console 建立新 key，並**立即撤銷（revoke）舊 key**。
2. 用新 key 與新密碼重跑第 3、4 步。
3. 到 Console 檢查用量是否有異常。

### 重設預算估算

預算是各瀏覽器自己在 `localStorage` 累計。設定抽屜的「清除此瀏覽器記住的密碼」**只清除密碼**，不會清除花費。若要重設，請在該瀏覽器的開發者工具（F12）→ Application → Local Storage 刪除形如 `spent:YYYY-MM-DD` 的項目，或清除該網站資料。重設估算不影響 Anthropic 實際額度。

### 修改 prompt

直接編輯 `prompts/system-prompt.md` 或 `prompts/ddx-prompt.md`，然後重新產生並提交：

```powershell
node scripts/build-prompts.mjs
```

```powershell
git add -A prompts docs/prompts.js worker/src/prompt.ts
```

```powershell
git commit -m "Update prompts"
```

```powershell
git push
```

## 7. 本機開發

1. 啟動靜態伺服器（`localhost` 可使用 WebCrypto）：

```powershell
python -m http.server 8080 --directory docs
```

2. 開啟 <http://localhost:8080>。改完 prompt 後請先執行 `node scripts/build-prompts.mjs`。

## 8. 常見問題

| 訊息或現象 | 原因與處理 |
|---|---|
| 「此站台尚未設定金鑰」 | `docs/secret.js` 仍是 `null`。完成第 3、4 步，並確認已 push、等 Pages 發布。 |
| 「密碼錯誤」 | 密碼不符（AES-GCM 驗證失敗）。向管理者確認；若剛更換密碼，清除已記住的密碼後重新輸入。 |
| 401，「金鑰無效或已被撤銷」 | key 已被撤銷或貼錯。重新建立 key 並重跑第 3、4 步。 |
| 429，Anthropic 速率限制 | 等幾十秒再試。 |
| 「Anthropic 額度已用完」 | 本月促銷額度耗盡，等下次發放日。**不要儲值或開 auto-reload。** |
| 「本月預算已用完」 | 該瀏覽器的估算達 `MONTHLY_BUDGET_USD`；可調高 `docs/config.js` 或依上節重設估算。 |
| 無法解鎖／WebCrypto 不可用 | 頁面必須在 `https` 或 `localhost` 下開啟，用 `http://` 區網位址或 `file://` 會失敗；請改用新版 Chrome/Edge/Safari。 |
| 修改後網頁沒變 | Pages 發布需約 1 分鐘；強制重新整理（Ctrl+F5）。 |

## 9. 進階選項：Cloudflare Worker

Worker 版把 API key 留在伺服器端（不進瀏覽器），並提供 Durable Object 強一致的全科室共用預算與每 IP 速率限制；適合人數較多或不能接受「知道密碼就拿得到 key」的情境。

> **重要：目前 `docs/app.js` 是針對免後端版撰寫，直接呼叫 Anthropic API，不會連到 Worker。** 若要改用 Worker，需從 git 歷史取回先前連接 Worker 的前端（`cf23937` 或更早版本的 `docs/app.js`、`docs/index.html`），本文不涵蓋該切換步驟。`worker/` 目錄本身仍可部署。

以下為濃縮步驟（皆在 `worker/` 目錄執行，需 Node.js ≥ 20、Cloudflare 帳號）：

1. 安裝並登入：

```powershell
cd worker
```

```powershell
npm install
```

```powershell
npx wrangler login
```

2. 設定 secrets（依提示貼上，不會顯示於畫面）：

```powershell
npx wrangler secret put ANTHROPIC_API_KEY
```

```powershell
npx wrangler secret put ACCESS_TOKEN
```

3. 編輯 `wrangler.toml` 的 `[vars]`：`BUDGET_USD = "90"`、`BUDGET_RESET_DAY = "26"`、`BUDGET_TZ_OFFSET_HOURS = "8"`、`RATE_LIMIT_PER_HOUR = "30"`、`DEFAULT_MODEL = "claude-opus-5-5"`，以及 `ALLOWED_ORIGINS`（必須含 `https://moved-brian.github.io`，不含路徑與結尾斜線；本機開發加 `http://localhost:8080`）。
4. 部署，記下輸出的 `https://<worker名稱>.<子網域>.workers.dev`：

```powershell
npx wrangler deploy
```

5. 本機開發 Worker：複製 `.dev.vars.example` 為 `.dev.vars`（已列入 `.gitignore`，勿提交）並填入金鑰，再執行 `npx wrangler dev`。
6. Worker 的預算以 Durable Object 計數，錯誤碼 `401` 密碼不符、`402` 預算用盡、`429` 速率限制；可用 `npx wrangler tail` 查看日誌。目前沒有重設預算計數器的管理端點，重設 Worker 計數不會退還 Anthropic 已計費的金額。
