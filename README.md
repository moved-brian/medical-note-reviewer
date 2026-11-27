# 病歷英文修訂助手

協助台灣醫師修訂英文住院病歷的靜態網頁工具。貼上（或上傳截圖）英文病歷後，由 Claude 一次輸出四個段落：修改後全文、修改說明、Problem list、Assessment & plan。

- API 金鑰只存在 Cloudflare Worker，不進入瀏覽器。
- Worker 以 Durable Object 強一致累計花費，達**每月預算上限（預設 USD 90）**即停止服務，到下個重置日（預設每月 26 日）自動恢復。
- 前端以 GitHub Pages 託管（`docs/`），無需 build step。

> **注意：本工具所有輸出皆為草稿，須由醫師逐項確認後才可使用。**

## 功能

- 四個輸出段落，固定順序與標題：一、修改後全文／二、修改說明／三、Problem list／四、Assessment & plan
- 文字輸入（可貼上，或拖放 `.txt` / `.md` 檔）與圖片輸入（多張，前端縮圖後送出，Claude vision 先轉錄再處理）
- 多輪比對：同一頁連續貼入第二、第三份紀錄，Claude 可比對同一對話中的紀錄是否矛盾
- 每月預算上限（預設 USD 90、每月 26 日重置），請求前預留、完成後結算；超過上限回 `402`、停用送出鈕並顯示重置日期
- 模型可選 `claude-opus-5-5`（預設）或 `claude-sonnet-5-5`；effort 可選 `medium`（預設）/ `high`
- **鑑別診斷按鈕**：四段完成後才出現，點擊另外呼叫一次 API（effort 固定 high），針對主要問題列出 5 個 differential diagnosis，每項含「為什麼像／為什麼不像／如何鑑別（症狀、PE、lab/image）」與 can't-miss 提醒；結果會一起複製與下載
- 程式碼框一鍵複製、整份結果「複製 Markdown」與「下載 .md」
- 速率限制：每個 IP 每小時預設 30 次請求

## 架構

```mermaid
flowchart LR
  B["瀏覽器<br/>GitHub Pages（docs/）"] -->|"HTTPS + Bearer ACCESS_TOKEN<br/>SSE 串流"| W["Cloudflare Worker<br/>（worker/）"]
  W <-->|"reserve / settle / release"| D[("Durable Object<br/>BudgetCounter")]
  W -->|"ANTHROPIC_API_KEY（secret）"| C["Anthropic Claude API"]
```

- **瀏覽器**：單頁 HTML/CSS/JS，以 `marked` + `DOMPurify` 渲染 Markdown，不保存任何 API 金鑰。
- **Cloudflare Worker**：路由、CORS、認證、速率限制與 SSE 轉送；系統提示（system prompt）固定在伺服器端。
- **Durable Object（`BudgetCounter`）**：以 SQLite storage 強一致地記錄 `spent_usd`、`reserved_usd` 與速率限制計數，避免併發請求超支。
- **Anthropic Claude API**：透過官方 `@anthropic-ai/sdk` 以 streaming 呼叫，並啟用伺服器端 fallback。

## 快速開始

1. 準備 Node.js ≥ 20、Cloudflare 帳號、GitHub 帳號與 Anthropic API key。
2. 在 `worker/` 設定 secrets（`ANTHROPIC_API_KEY`、`ACCESS_TOKEN`）並執行 `npx wrangler deploy`。
3. 確認 Anthropic Console 的 Billing 頁有每月促銷額度（Max 方案每月 USD 100），且未開啟 auto-reload。
4. 將專案推送到 GitHub，於 Settings → Pages 選擇 `main` 分支、`/docs` 資料夾。
5. 開啟 Pages 網址，於設定抽屜填入 `WORKER_URL` 與 `ACCESS_TOKEN`。

完整步驟、本機開發與常見問題請見 **[DEPLOY.md](DEPLOY.md)**。

## 使用方式

### 貼上病歷文字

1. 將病歷文字貼入上方 `textarea`，或直接拖放 `.txt` / `.md` 檔。
2. 送出前請先去識別化（見下方「隱私與法規提醒」）。
3. 點選送出，結果會以串流方式即時顯示於結果區。

### 上傳病歷圖片

1. 點選或拖放圖片至圖片上傳區，可一次加入多張（每請求最多 4 張）。
2. 前端會將圖片縮到長邊 ≤ 1568 px、JPEG 品質 0.85 後再送出；可點縮圖右上角移除。
3. Claude 會先忠實轉錄圖中文字，看不清的字以 `[unclear]` 標示，再以轉錄後的文字處理。請務必核對轉錄內容。

### 設定抽屜（齒輪圖示）

- `WORKER_URL`、`ACCESS_TOKEN`：儲存於瀏覽器 `localStorage`（`ACCESS_TOKEN` 並非高機密，請勿於公用電腦保存）。
- 模型：Opus 5.5（預設）／ Sonnet 5.5（較省費用）。
- effort：`medium` ／ `high`（預設 `high`）。

### 多輪比對（同一對話多份紀錄）

1. 第一份紀錄送出並取得結果後，於同一頁貼上第二份紀錄再次送出。
2. 前端會連同先前的對話一併送出，讓 Claude 比對兩份紀錄是否互相矛盾。
3. 頁面會顯示目前對話包含的紀錄數；點選「新病歷（清除對話）」可重置。

### 複製與下載

- 每個程式碼框右上角有「複製」鈕，可單獨複製修改後全文或 Problem list。
- 整份結果可使用「複製 Markdown」或「下載 .md」。

## 費用與預算

### 定價（USD / 1M tokens）

| 模型 | input | output | cache read |
|---|---:|---:|---:|
| `claude-opus-5-5`（預設） | 4.00 | 20.00 | 0.20 |
| `claude-sonnet-5-5` | 2.00 | 10.00 | 0.10 |

cache write 以 input 單價的 1.25 倍計。上表為本專案 Worker 內定價表所採用的數值，實際計費以 Anthropic 官方公告為準。

### 單份病歷實測（2026/11/27，`samples/sample-note.md`，Opus 5.5，effort high）

| 輸入方式 | input tokens | output tokens（含 thinking） | 費用 | 耗時 |
|---|---:|---:|---:|---:|
| 文字（首次，system prompt 寫入快取） | 636 + 3,791 cache write | 11,727 | **$0.26** | 100 s |
| 圖片（快取命中） | 1,127 + 3,791 cache read | 8,867 | **$0.18** | 75 s |
| 文字，effort medium | — | — | **$0.25** | 約 110 s |
| 鑑別診斷按鈕（effort high） | — | — | **$0.16** | 約 90 s |

> effort medium 在這個任務上省不了多少：輸出大多是四段實際內容而不是 thinking。要明顯省錢請改 Sonnet 5.5。

實際輸出比原先估的 6,000 tokens 多，主要是 thinking 與四段完整內容。以每份約 $0.2 到 $0.3 估算，USD 90 的月預算約可處理 **300 到 450 份**（Opus 5.5）；改用 Sonnet 5.5 或 effort medium 約可減半。實測輸出範例見 `samples/sample-output-text.md` 與 `samples/sample-output-image.md`。

### 為什麼是「每月」預算

Anthropic 的 Max 方案會在每月固定日期（本專案預設 26 日）發放 USD 100 的 API 促銷額度，**一個月內有效、用不完作廢**。因此 Worker 的預算以月為週期、在同一天重置，上限設 90 留 10 當緩衝。若你的額度發放日不同，改 `wrangler.toml` 的 `BUDGET_RESET_DAY` 即可。

### 預算如何運作（Durable Object 軟上限）

1. 請求進來時，Worker 以「輸入字元數 ÷ 4」估算 input tokens，並加上固定 8,000 output tokens 計價，向 Durable Object 預留（reserve）額度。若 `已花費 + 已預留 + 本次估算 > 預算` 即回 `402`。
2. 串流結束後，依實際 usage 結算（settle），釋放預留並加上實際花費。
3. 串流中斷或例外時釋放預留（release）；另有 10 分鐘 alarm 清除未結算的預留。

因預留以較保守的 8,000 output tokens 估算，預算列顯示的金額可能略高於實際花費。

> **硬上限來自 Anthropic 本身**：促銷額度用完、且購買餘額為 0、auto-reload 關閉時，API 會直接拒絕請求，不會扣信用卡。Durable Object 計數是應用程式層的**軟上限**，目的是在額度耗盡前先停下來、並讓前端顯示「本月已用多少」。請勿開啟 auto-reload，否則額度用完會自動刷卡購買。

## 隱私與法規提醒

- **去識別化（PHI）**：貼上前請移除姓名、病歷號、床號、身分證號、電話、住址等可識別個人的資訊，並依本院規範處理日期等資料。圖片同樣須先遮蔽上述資訊。
- **資料傳送**：病歷內容會經由 Cloudflare Worker 傳送至 Anthropic API。Anthropic 表示 API 資料預設不用於模型訓練，但資料政策與保存期限可能變動，請自行查閱 Anthropic 與 Cloudflare 的最新條款。
- **院內規範**：使用前請確認院內規範允許將病歷內容傳送至第三方 API；必要時先取得院方核准。
- **草稿性質**：Claude 的輸出僅供參考，不構成醫療決策。修改內容、Problem list 與 A&P 均須由執業醫師確認。系統提示已要求模型不得新增原文沒有的事實，但仍須逐字核對。
- **存取密碼**：`ACCESS_TOKEN` 為同科室共用密碼，並非高機密認證，請勿外流。

## 專案結構

```
.
├─ SPEC.md                 ← 架構與 API 規格（單一事實來源）
├─ README.md               ← 專案說明
├─ DEPLOY.md               ← 部署步驟：Cloudflare + GitHub Pages
├─ LICENSE                 ← MIT
├─ .gitignore
├─ samples/
│   └─ sample-note.md      ← 去識別化的虛構病歷範例，供測試
├─ docs/                   ← GitHub Pages 根目錄＝前端
│   ├─ index.html
│   ├─ app.js
│   ├─ style.css
│   └─ config.js           ← 站台預設 WORKER_URL（可填好讓同事免設定）
└─ worker/                 ← Cloudflare Worker 後端
    ├─ package.json
    ├─ wrangler.toml
    ├─ tsconfig.json
    ├─ .dev.vars.example
    └─ src/
        ├─ index.ts        ← 路由、CORS、auth、SSE
        ├─ claude.ts       ← 呼叫 Anthropic SDK（streaming）
        ├─ budget.ts       ← Durable Object：預算預留／結算、速率限制、定價表
        └─ prompt.ts       ← system prompt（繁體中文）
```

## 參考專案

本專案未找到功能完全相同的開源專案，以下為各部分的參考來源（採用前請實際開 repo 確認維護狀況與授權）：

- [llmkit](https://github.com/smigolsmigol/llmkit)（MIT）：Cloudflare Workers 上的 AI gateway，預算「預留 → 結算」流程的主要參考。
- [mrdear/cloudflare-ai-proxy](https://github.com/mrdear/cloudflare-ai-proxy)：最小化 Worker proxy 的結構與 CORS 寫法。
- [Pl4tt/OpenScribe](https://github.com/Pl4tt/OpenScribe)（MIT）：以 Claude/LLM 產生結構化病歷的 prompt 設計。
- [JustinHsu1019/MedPlan](https://github.com/JustinHsu1019/MedPlan)：SOAP 結構引導 LLM 產生 assessment 與 plan 的研究程式碼。
- [Sivan22/llm_ocr](https://github.com/Sivan22/llm_ocr)：靜態瀏覽器 app 結合 vision LLM 的圖文並排校對介面。
- [MEDEC](https://github.com/abachaa/MEDEC)：臨床 note 錯誤偵測與修正的 benchmark，可用於設計測試案例。

## 授權

本專案以 [MIT License](LICENSE) 釋出。
