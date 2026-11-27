# 病歷英文修訂助手 — 架構與 API 規格（SPEC）

> 本文件是整個專案的「單一事實來源」。前端、後端、文件三組人各自依此實作，互不等待。

> **2026/11/28 架構變更：改為「免後端版」為預設。** 使用者決定不部署 Cloudflare。API key 以共用密碼加密（PBKDF2-SHA256 + AES-256-GCM）後放在 `docs/secret.js`，瀏覽器輸入密碼解密後直接呼叫 Anthropic API（`anthropic-dangerous-direct-browser-access`）。預算改為每個瀏覽器各自估算。`worker/` 保留為進階選項，但目前的 `docs/app.js` 只支援直連模式。以下 §3–§5 的 Worker 合約描述的是進階選項；prompt 的單一來源改為 `prompts/*.md`，由 `scripts/build-prompts.mjs` 產生 `docs/prompts.js` 與 `worker/src/prompt.ts`。

## 1. 目標

一個放在 GitHub Pages 的靜態網頁，讓同事貼上英文住院病歷（或上傳病歷截圖／照片），
由 Claude 完成四件事並以 Markdown 輸出：（API 金鑰藏在 Worker，預算用 Durable Object 強一致計數）

1. 修改文法（修改後全文放在程式碼框）
2. 修改說明表格（原文｜修改後｜原因）
3. Problem list（Active / Underlying，程式碼框）
4. Assessment & plan

API 金鑰不能放在前端，因此由一個 **Cloudflare Worker** 代理呼叫 Claude API，並用 Durable Object 累計花費，
達到**每月預算上限（預設 USD 90）就停止服務，到下個重置日自動恢復**。
使用者的 Anthropic 帳號是 Max 方案，每月 26 日發 USD 100 促銷額度、一個月內有效，因此預算以月為週期、26 日重置。

## 2. 目錄結構（各組只碰自己的資料夾）

```
.
├─ SPEC.md                 ← 本文件（Fable）
├─ README.md               ← 專案說明（Haiku）
├─ DEPLOY.md               ← 部署步驟：Cloudflare + GitHub Pages（Haiku）
├─ .gitignore              ← （Haiku）
├─ samples/
│   └─ sample-note.md      ← 去識別化的假病歷範例，供測試（Haiku）
├─ docs/                   ← GitHub Pages 根目錄＝前端（Sonnet）
│   ├─ index.html
│   ├─ app.js
│   ├─ style.css
│   └─ config.js           ← 站台預設 WORKER_URL（commit 進 repo）
└─ worker/                 ← Cloudflare Worker 後端（Opus）
    ├─ package.json
    ├─ wrangler.toml
    ├─ tsconfig.json
    ├─ .dev.vars.example
    └─ src/
        ├─ index.ts        ← 路由、CORS、auth、SSE
        ├─ claude.ts       ← 呼叫 Anthropic SDK（streaming）
        ├─ budget.ts       ← Durable Object：預算預留/結算、速率限制、定價表
        └─ prompt.ts       ← system prompt（繁中，見 §6）
```

## 3. 技術選型（已決定，不再討論）

| 項目 | 選擇 | 理由 |
|---|---|---|
| 前端 | 純 HTML/CSS/JS，無 build step | GitHub Pages 直接 serve `docs/` |
| Markdown 渲染 | `marked` + `DOMPurify`，從 cdnjs 載入並鎖版本 | 不自己寫 parser |
| 後端 | Cloudflare Worker（TypeScript）+ Durable Object | 免費額度足夠、全球邊緣、秘密不外洩；DO 是強一致，預算不會漏算 |
| Claude SDK | `@anthropic-ai/sdk`（官方，支援 Workers 的 fetch runtime） | 不手刻 HTTP |
| 預設模型 | `claude-opus-5-5` | 品質優先；可在設定切成 `claude-sonnet-5-5` 省錢 |
| Thinking | adaptive（Opus 5.5 省略 `thinking` 參數即為 adaptive），`output_config.effort` 預設 `high` | Opus 5.5 預設 effort 是 medium，要明確設定 |
| Fallback | `betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"` | 醫療內容可能誤觸 safety classifier，由伺服器端自動 fallback |
| 串流 | SDK `client.beta.messages.stream()` → 轉成 SSE 回前端 | 輸出長，避免 timeout |
| Prompt caching | system prompt 加 `cache_control: {type:"ephemeral"}` | system prompt 固定且長 |
| 認證 | 共用密碼 `ACCESS_TOKEN`（Bearer） | 同科室同事使用，簡單即可 |

**不要做的事**：不用 `budget_tokens`、不用 `temperature`、不做 assistant prefill、不把 API key 放前端、不用 `tool_choice: any`。

## 4. HTTP API 合約（前後端共同遵守）

所有端點都在 Worker 上，前端用 `WORKER_URL` 設定。

### 4.1 CORS
- `Access-Control-Allow-Origin`: 由環境變數 `ALLOWED_ORIGINS`（逗號分隔）決定；開發時含 `http://localhost:*` 與 `http://127.0.0.1:*`。
- 允許 `Authorization, Content-Type`；方法 `GET, POST, OPTIONS`。

### 4.2 認證
- 除 `OPTIONS` 外，所有請求帶 `Authorization: Bearer <ACCESS_TOKEN>`。
- 失敗 → `401 {"error":{"code":"unauthorized","message":"..."}}`。

### 4.3 `GET /api/status`
回傳預算狀態，前端載入時與每次完成後呼叫一次。

```json
{
  "spent_usd": 12.3456,
  "budget_usd": 90,
  "remaining_usd": 77.6544,
  "disabled": false,
  "period_start": "2026-11-25T16:00:00.000Z",
  "period_end": "2026-12-25T16:00:00.000Z",
  "reset_day": 26,
  "default_model": "claude-opus-5-5",
  "models": ["claude-opus-5-5", "claude-sonnet-5-5"]
}
```

`spent_usd` 是**本週期**的花費；`period_end` 是下次重置時間（UTC ISO），前端顯示為「MM/DD 重置」。

### 4.4 `POST /api/review`
請求：

```json
{
  "model": "claude-opus-5-5",          // 可省略；只接受 models 清單中的值
  "effort": "medium",                  // 可省略；"medium"（預設）| "high"
  "mode": "review",                    // 可省略；"review"（四段）| "ddx"（鑑別診斷，強制 effort high）
  "messages": [                        // Anthropic Messages 格式，由前端維護整段對話
    {
      "role": "user",
      "content": [
        { "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": "<base64>" } },
        { "type": "text", "text": "<使用者貼上的病歷原文>" }
      ]
    },
    { "role": "assistant", "content": "<上一輪 Claude 的完整 Markdown 回覆>" },
    { "role": "user", "content": [ { "type": "text", "text": "<第二份病歷>" } ] }
  ]
}
```

規則：
- `messages` 最後一筆必須是 `user`；最多 **20** 筆；圖片每張 base64 ≤ 5 MB，每請求最多 **4** 張；對話文字總長（含先前回覆）≤ 120,000 字元。違反 → `400 {"error":{"code":"bad_request",...}}`。
- 前端**不要**自己送 system prompt；system prompt 固定在 Worker 的 `prompt.ts`。
- `mode: "ddx"`：Worker 在主 system prompt 之後附加 `DDX_PROMPT`，只輸出「## 五、Differential diagnosis」。前端在四段完成後顯示按鈕，點擊才呼叫；請求的 `messages` 為目前對話加上一筆固定的 user 文字，**結果不加回對話**。
- Worker 把對話原封不動（加上 system）送給 Claude；多輪對話讓 Claude 能比對「同一對話裡貼過的其他紀錄」是否矛盾。

回應：`Content-Type: text/event-stream`，事件如下（每個事件 `event:` + `data:` JSON 一行）：

| event | data | 說明 |
|---|---|---|
| `delta` | `{"text":"..."}` | 文字片段，前端 append 後即時渲染 |
| `usage` | `{"input_tokens":n,"output_tokens":n,"cache_read_input_tokens":n,"cache_creation_input_tokens":n,"cost_usd":0.0,"spent_usd":0.0,"budget_usd":90,"period_end":"..."}` | 串流結束時送一次 |
| `done` | `{"stop_reason":"end_turn"}` | 正常結束 |
| `error` | `{"code":"...","message":"..."}` | 之後連線關閉 |

`error.code` 列舉：`unauthorized`、`bad_request`、`budget_exceeded`、`rate_limited`、`refusal`（Claude 拒答且 fallback 也拒答）、`upstream`（Anthropic 回錯）、`internal`。

預算檢查在**串流開始前**做：`spent_usd >= budget_usd` → 直接回 `402` JSON（非 SSE）`{"error":{"code":"budget_exceeded",...}}`。

### 4.5 速率限制（Worker）
每個 IP 每小時最多 `RATE_LIMIT_PER_HOUR`（預設 30）次 `/api/review`，在同一個 Durable Object 內計數；超過 → `429 {"error":{"code":"rate_limited",...}}`。

## 5. Worker 環境變數 / 綁定

| 名稱 | 類型 | 說明 |
|---|---|---|
| `ANTHROPIC_API_KEY` | secret | `wrangler secret put` |
| `ACCESS_TOKEN` | secret | 同事共用密碼 |
| `BUDGET_USD` | var | 每月上限，預設 `90` |
| `BUDGET_RESET_DAY` | var | 每月重置日，預設 `26` |
| `BUDGET_TZ_OFFSET_HOURS` | var | 重置日的時區，預設 `8` |
| `ALLOWED_ORIGINS` | var | 例：`https://<user>.github.io,http://localhost:8080` |
| `RATE_LIMIT_PER_HOUR` | var | 預設 `30` |
| `DEFAULT_MODEL` | var | 預設 `claude-opus-5-5` |
| `BUDGET` | Durable Object namespace（class `BudgetCounter`，SQLite storage，單一實例 id `global`） | 存 `spent:<period>`、reservations（含 period）、`ratelimit:<ip>:<hour>` |

預算流程（避免併發超支）：
1. 請求進來 → DO `reserve(estimate)`：估算值 = 以輸入字元數/4 估 input tokens + 固定 8,000 output tokens 計價；若 `spent + reserved + estimate > budget` → 拒絕（402）。
2. 串流結束 → DO `settle(reservation_id, actual_cost)`：扣掉預留、加上實際。
3. 串流中斷/例外 → DO `release(reservation_id)`；DO 另設 10 分鐘 alarm 清掉未結算的預留。

定價表（USD / 1M tokens；cache write 以 input 的 1.25 倍計）：

| model | input | output | cache read |
|---|---|---|---|
| claude-opus-5-5 | 4.00 | 20.00 | 0.20 |
| claude-sonnet-5-5 | 2.00 | 10.00 | 0.10 |

花費 = Σ(各類 tokens × 單價)。串流結束取 `finalMessage().usage` 計算後 `settle` 到 DO。即便如此 README 仍要提醒在 Anthropic Console 另設 spend limit 作第二道保險。

## 6. System prompt（放在 `worker/src/prompt.ts`，繁體中文）

依使用者原始需求改寫成 system prompt，重點：

- 角色：協助台灣醫師修訂英文住院病歷的助手；說明文字用台灣醫師習慣的正式繁體中文，醫學名詞保留英文。
- 若 user 內容含圖片：先忠實轉錄圖中文字（不臆測看不清的字，用 `[unclear]` 標示），再把轉錄文字當作原文處理。
- 主流程三段固定順序與標題：`## 一、修改後全文`、`## 二、修改說明`、`## 三、Problem list`。附加段落各自由按鈕觸發：`## 四、Assessment & plan`（mode ap）、`## 五、Differential diagnosis`（mode ddx）、`## 六、Summary`（mode summary），prompt 分別在 `prompts/ap-prompt.md`、`ddx-prompt.md`、`summary-prompt.md`。
- 一、文法修改規則（照使用者原文逐條列入）：只改文法/拼字/用字/句構，不改臨床內容、不加資訊；保留 `#` 條列格式、縮寫、商品名/學名選擇；日期統一西元 `YYYY/MM/DD`（民國年換算）；數字與單位間空一格、毫升寫 `mL`；商品名字首大寫、學名小寫；夾雜的中文改寫成完整英文句；全文放在 ```` ```text ```` 程式碼框。
- 二、表格欄位「原文｜修改後｜原因」，每格精簡、不可過寬；同類拼字錯誤合併一列；有歧義時不反問，採最可能寫法並註明「如果你的意思是 X，請改成 Y」；若與同一對話中其他紀錄矛盾，指出並分別給兩種改法。
- 三、Problem list：依本次住院影響程度排序，分 `Active problems` / `Underlying`；名稱沿用病歷診斷用語；下一行列關鍵數據與處置（s/p…）；不寫病歷沒有的檢查/結果/日期、不推測；結局（如死亡時間）不列為 problem；放程式碼框；最後幾句說明命名與排序的取捨。
- 四、Assessment & plan：英文條列；每個 problem 下 Assessment（supporting findings、risk factors、severity 評分）與 Plan（workup、treatment、monitoring）分開。
- 不輸出前言或結語，直接從 `## 一、` 開始。
- 五、Differential diagnosis（僅 `mode: "ddx"`，獨立附加 prompt）：針對主要 Active problem 列 5 個鑑別診斷，由最可能到最不可能，每項「為什麼像／為什麼不像／如何鑑別（症狀、PE、lab/image）」，最後一段 can't-miss。

## 7. 前端行為（docs/）

- 單頁。上方：病歷文字 `textarea`（可拖放 `.txt`/`.md` 檔自動填入）、圖片上傳區（點選或拖放，多張，前端用 canvas 縮到長邊 ≤ 1568 px、JPEG 品質 0.85 後再 base64，顯示縮圖與移除按鈕）。
- 設定抽屜（齒輪圖示）：`WORKER_URL`、`ACCESS_TOKEN`（存 `localStorage`，提醒不是高機密）、模型（Opus 5.5 / Sonnet 5.5）、effort（medium / high）。
- 右上角顯示預算：`已用 $12.35 / $100`，進度條；`disabled` 時送出鈕停用並顯示「預算已用完」。
- 送出後：以 `fetch` 讀 SSE，`delta` 即時 append 並用 `marked` + `DOMPurify` 渲染到結果區；每個 ```` ``` ```` 程式碼框右上角有「複製」鈕；整份結果有「複製 Markdown」與「下載 .md」。
- 對話模式：同一頁可連續貼第二、第三份病歷，前端把先前的 user/assistant 訊息一起送出（符合 §4.4）；「新病歷（清除對話）」按鈕重置。顯示目前對話包含幾份紀錄。
- 錯誤以 toast 顯示 `error.message`；`budget_exceeded` 另外把預算區塊變紅。
- 頁面頂端有一行固定提醒：**請先去識別化（移除姓名、病歷號、床號、日期以外的身分資訊）再貼上**。
- 響應式（手機可用）、支援深色模式；中文介面。

## 8. 分工與驗收

| 誰 | 做什麼 | 驗收 |
|---|---|---|
| **Opus** | `worker/` 全部 + `prompt.ts` | `npm install && npx tsc --noEmit` 通過；`wrangler dev` 下 `curl /api/status` 正常；`/api/review` 以 `.dev.vars` 的金鑰能串流回來（若無金鑰，至少驗 401/400/402 路徑） |
| **Sonnet（研究）** | 已完成：GitHub 類似專案調查，見 `RESEARCH.md` | — |
| **Sonnet** | `docs/` 全部 | `npx serve docs` 開啟後，無 console error；用 mock（`WORKER_URL` 指向不存在時）顯示錯誤 toast；UI 符合 §7 |
| **Haiku** | `README.md`、`DEPLOY.md`、`.gitignore`、`samples/` | 步驟可照做；用詞繁中、術語英文 |
| **Fable** | 整合、`git init`、本機整體測試、修正 | 前後端接得起來 |

**時程**：三組並行；Fable 最後整合。
