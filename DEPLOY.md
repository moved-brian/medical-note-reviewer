# 部署指南（DEPLOY）

本文說明如何把「病歷英文修訂助手」部署到 Cloudflare Workers（後端）與 GitHub Pages（前端）。

> 除非另有說明，所有 PowerShell 指令皆在專案根目錄執行。

## 前置條件

1. **Node.js ≥ 20**：執行 `node -v` 確認版本。
2. **Cloudflare 帳號**（免費方案即可）。
3. **GitHub 帳號**。
4. **Anthropic API key**：於 Anthropic Console 建立，請勿使用其他服務的金鑰。
5. **Git**：用於推送到 GitHub。

```powershell
node -v
```

## 一、Cloudflare Worker 後端

1. 進入 worker 目錄：

```powershell
cd worker
```

2. 安裝相依套件：

```powershell
npm install
```

3. 登入 Cloudflare（會開啟瀏覽器授權）：

```powershell
npx wrangler login
```

4. 設定 Anthropic API 金鑰。指令會提示輸入，貼上後按 Enter；金鑰不會顯示於畫面：

```powershell
npx wrangler secret put ANTHROPIC_API_KEY
```

5. 設定同事共用的存取密碼 `ACCESS_TOKEN`（請自訂一組夠長的隨機字串）：

```powershell
npx wrangler secret put ACCESS_TOKEN
```

6. 編輯 `worker/wrangler.toml` 的 `[vars]` 區段。範例如下：

```toml
[vars]
BUDGET_USD = "90"            # 每月上限（USD）
BUDGET_RESET_DAY = "26"      # 每月重置日，對齊 Console 發放促銷額度的日期
BUDGET_TZ_OFFSET_HOURS = "8" # 台灣時區
ALLOWED_ORIGINS = "https://<你的GitHub帳號>.github.io,http://localhost:8080"
RATE_LIMIT_PER_HOUR = "30"
DEFAULT_MODEL = "claude-opus-5-5"
```

   - `ALLOWED_ORIGINS` **必須包含** GitHub Pages 的 origin：`https://<你的GitHub帳號>.github.io`（只含協定與網域，不含路徑、不含結尾斜線）。
   - `http://localhost:8080` 供本機開發使用，正式環境可省略。

7. 部署 Worker：

```powershell
npx wrangler deploy
```

   首次部署時，Wrangler 會依 `wrangler.toml` 的 migrations 設定自動建立 Durable Object（`BudgetCounter`，SQLite），無須另外操作。

8. 部署完成後，終端機會顯示 `https://<worker名稱>.<子網域>.workers.dev`。複製此網址，稍後填入前端的 `WORKER_URL`。

9. （選用）驗證後端是否正常回應。將 `<ACCESS_TOKEN>` 換成第 5 步設定的值：

```powershell
Invoke-RestMethod -Uri "https://<worker名稱>.<子網域>.workers.dev/api/status" -Headers @{ Authorization = "Bearer <ACCESS_TOKEN>" }
```

10. 回到專案根目錄：

```powershell
cd ..
```

## 二、Anthropic Console 確認額度（強烈建議）

1. 登入 Anthropic Console → **Billing**，確認 Promotional credits 清單中有每月 USD 100 的「API credit (Max)」，並記下 **Date granted** 的日期（例如 26 日）；`wrangler.toml` 的 `BUDGET_RESET_DAY` 要和它一致。
2. 確認 **auto-reload 保持關閉**、購買餘額為 0。這樣額度用完 API 就會停止，不會自動刷卡。
3. （選用）在 Settings → Limits 設定 monthly spend limit 與 email 通知，作為額外保險。

## 三、推送到 GitHub

1. 初始化本機 Git 儲存庫：

```powershell
git init
```

2. 加入所有檔案。`.gitignore` 會排除 `.dev.vars` 與 `node_modules/` 等不應上傳的檔案：

```powershell
git add .
```

3. 檢查待提交的清單，確認沒有 `.dev.vars` 或其他含金鑰的檔案：

```powershell
git status
```

4. 建立提交：

```powershell
git commit -m "chore: initial commit"
```

5. 在 GitHub 網頁上建立一個空的新 repository（例如 `<repo>`），不要勾選 README 或 .gitignore 初始化選項。

6. 將預設分支命名為 `main`：

```powershell
git branch -M main
```

7. 加入遠端儲存庫（請替換為你的帳號與 repo 名稱）：

```powershell
git remote add origin https://github.com/<你的GitHub帳號>/<repo>.git
```

8. 推送：

```powershell
git push -u origin main
```

## 四、啟用 GitHub Pages

1. 進入 GitHub repository → **Settings** → **Pages**。
2. 於 **Build and deployment** 的 Source 選擇 **Deploy from a branch**。
3. Branch 選 **`main`**，資料夾選 **`/docs`**，按 **Save**。
4. 等待約 1 至 2 分鐘，頁面上方會顯示網址：`https://<你的GitHub帳號>.github.io/<repo>/`。

## 五、前端設定

建議管理者先把 Worker 網址寫進 `docs/config.js`，commit 後同事就只需要輸入共用密碼：

```js
window.APP_CONFIG = { WORKER_URL: "https://<worker名稱>.<子網域>.workers.dev" };
```

每位同事第一次使用：

1. 開啟 GitHub Pages 網址。
2. 點選右上角的齒輪圖示，開啟設定抽屜。
3. 填入 `ACCESS_TOKEN`（第一節第 5 步設定的值）。若 `config.js` 沒填，也要填 `WORKER_URL`（第一節第 8 步的網址）。
4. 點選「測試連線」，確認預算列顯示「本月已用 $x / $90 · MM/DD 重置」。

> `ACCESS_TOKEN` 會儲存於瀏覽器 `localStorage`，僅供同科室使用，請勿於公用電腦保存。

## 六、本機開發

1. 建立本機環境變數檔（由範例複製）：

```powershell
Copy-Item worker\.dev.vars.example worker\.dev.vars
```

2. 以記事本編輯 `worker\.dev.vars`，填入 `ANTHROPIC_API_KEY` 與 `ACCESS_TOKEN`。此檔已列入 `.gitignore`，請勿提交：

```powershell
notepad worker\.dev.vars
```

3. 啟動 Worker 本機服務（會佔用此終端機，預設位於 `http://localhost:8787`）：

```powershell
cd worker
```

```powershell
npx wrangler dev
```

4. 另開一個終端機，回到專案根目錄，啟動前端靜態伺服器（預設位於 `http://localhost:8080`）：

```powershell
npx serve docs -l 8080
```

5. 開啟 `http://localhost:8080`，於設定抽屜將 `WORKER_URL` 設為 `http://localhost:8787`，`ACCESS_TOKEN` 與 `.dev.vars` 中的值相同。

## 七、常見問題

### CORS 錯誤（console 出現 "blocked by CORS policy"）

- 確認 `ALLOWED_ORIGINS` 包含前端的 origin：`https://<你的GitHub帳號>.github.io`。注意不要加入路徑 `/<repo>/`，也不要加結尾斜線。
- 修改 `wrangler.toml` 後必須重新部署：`npx wrangler deploy`。
- 本機開發時，`ALLOWED_ORIGINS` 需包含 `http://localhost:8080`。

### 401 `unauthorized`

- `ACCESS_TOKEN` 不符。確認設定抽屜中的值與 Worker secret 相同。
- 若要更換密碼，重新執行 `npx wrangler secret put ACCESS_TOKEN`（會覆蓋舊值，並需同步更新所有同事的設定）。

### 402 `budget_exceeded`

- 已花費加上已預留的金額達到 `BUDGET_USD`，服務自動停止，前端預算區塊會變紅並停用送出鈕。
- 處理方式見下方「如何重設預算計數器」。另請至 Anthropic Console 確認實際花費與 spend limit。

### 429 `rate_limited`

- 同一 IP 於一小時內超過 `RATE_LIMIT_PER_HOUR`（預設 30）次請求。請稍後再試，或調高 `wrangler.toml` 中的數值後重新部署。

### 400 `bad_request`

- 病歷文字超過 60,000 字元、圖片超過單張 5 MB 或超過 4 張、或 `messages` 格式不符規格。請縮短內容或重新壓縮圖片。

### 500 `internal` / `upstream`

- `upstream` 表示 Anthropic 端回錯。可於 worker 目錄執行 `npx wrangler tail` 即時查看 Worker 日誌，並至 Anthropic 官方狀態頁確認服務狀況。

```powershell
npx wrangler tail
```

### 如何重設預算計數器

> **TODO**：目前尚未提供管理端點（admin endpoint）。暫定作法為重新部署並改用新的 Durable Object 名稱，或請專案維護者協助。待維護者補上管理端點後，本節再更新。
>
> 注意：重設 Worker 內的計數器**不會**退還 Anthropic 已實際計費的金額，請以 Anthropic Console 的實際用量為準。
