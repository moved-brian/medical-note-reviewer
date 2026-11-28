# 病歷英文修訂助手

協助台灣醫師修訂英文住院病歷的靜態網頁工具。貼上（或上傳截圖）英文病歷後，由 Claude 輸出三個主要段落：修改後全文、修改說明、Problem list；Assessment & plan、鑑別診斷、Summary 則是三個獨立按鈕，需要時再按、各自另外呼叫一次。

- 網站：<https://moved-brian.github.io/medical-note-reviewer/>
- 原始碼：<https://github.com/moved-brian/medical-note-reviewer>
- **預設為「免後端版」**：純靜態網站（GitHub Pages），不需架設任何伺服器；瀏覽器解開加密的 API key 後直接呼叫 Anthropic API。
- 另保留 Cloudflare Worker 後端作為「進階選項」（金鑰存於伺服器端、全科室共用預算與速率限制），見 [DEPLOY.md](DEPLOY.md) 最後一節。

> **注意：本工具所有輸出皆為草稿，須由醫師逐項確認後才可使用。**

## 功能

- 三個主要段落，固定順序與標題：一、修改後全文／二、修改說明／三、Problem list（交班格式：每行 `# ` 一個 problem，依危急度排序，處置與日期接在後面，慢性共病合併最後一兩行）
- 三個按鈕式附加段落（主要結果完成後才出現，各自另外呼叫一次，結果不進入對話，避免文字上限）：
  - **Assessment & plan**（effort high）：英文條列，每個 problem 的 Assessment（supporting findings、risk factors、severity 評分）與 Plan（workup、treatment、monitoring）分開
  - **鑑別診斷**（effort high）：5 個 differential diagnosis，每項含為什麼像／不像／如何鑑別，加 can't-miss
  - **Summary**（effort medium）：ICU/病房交班格式的病程摘要，一個程式碼框內含「診斷：」（`# ` 開頭、依危急度排序、處置與日期接在後面）、「病程/目前問題：」（日期開頭、→ 表示演變、5–8 行）、「計畫/注意事項：」（`> ` 開頭、Abx 固定第一行、(+)/(-) 表示用藥狀態）；全英文縮寫、日期 M/DD
- 文字輸入（可貼上，或拖放 `.txt` / `.md` 檔）與圖片輸入（最多 4 張，前端縮圖後送出，Claude vision 先轉錄再處理）
- 多輪比對：同一頁連續貼入第二、第三份紀錄，Claude 可比對同一對話中的紀錄是否矛盾
- 每個程式碼框一鍵複製；整份結果（含已按出的附加段落）可「複製 Markdown」或「下載 .md」
- 模型可選 `claude-opus-5-5`（預設）或 `claude-sonnet-5-5`；effort 可選 `medium`（預設）／`high`
- 每個瀏覽器各自累計本月預估花費，接近上限時停用送出（見「預算機制」）

## 架構（免後端版）

```mermaid
flowchart LR
  A["管理者<br/>docs/setup.html（瀏覽器內執行）"] -->|"API key + 共用密碼 → 密文"| S["docs/secret.js<br/>（只有密文，commit 進 repo）"]
  S --> P["GitHub Pages<br/>靜態網站 docs/"]
  P --> B["同事的瀏覽器<br/>輸入密碼 → 解密 → key 只存記憶體"]
  B -->|"HTTPS 串流<br/>直接呼叫"| C["Anthropic API<br/>api.anthropic.com/v1/messages"]
```

運作流程：

1. **加密**：管理者在 `docs/setup.html` 輸入 API key 與共用密碼，以 WebCrypto（PBKDF2-SHA256，600,000 次迭代 + AES-256-GCM）加密。整個過程在瀏覽器內執行，不傳送任何資料。輸出的密文貼進 `docs/secret.js` 並 commit；repo 中**只有密文**。
2. **解密**：使用者首次送出時，頁面詢問共用密碼，在瀏覽器內解密取得 key。密碼錯誤時 AES-GCM 驗證失敗，顯示「密碼錯誤」。key 只保存在記憶體，重新整理頁面即消失。
3. **密碼保存**：預設存於 `sessionStorage`（僅本分頁）；勾選「記住」才存於 `localStorage`。可由設定抽屜的「清除此瀏覽器記住的密碼」移除。
4. **呼叫 API**：瀏覽器直接 `POST https://api.anthropic.com/v1/messages`，使用 streaming，並帶入：
   - header `anthropic-dangerous-direct-browser-access: true`（允許瀏覽器直連）
   - beta `server-side-fallback-2026-07-01`，請求欄位 `fallbacks: "default"`
   - system prompt 啟用 prompt caching（`cache_control: ephemeral`）
5. **Prompt**：system prompt 與鑑別診斷 prompt 的單一來源是 `prompts/*.md`，由 `node scripts/build-prompts.mjs` 產生 `docs/prompts.js`（免後端版）與 `worker/src/prompt.ts`（Worker 版）。醫師可直接改 Markdown 後重新產生，不必動程式。

## 預算機制

### 每個瀏覽器各自估算（軟上限）

`docs/config.js` 可調整：

| 設定 | 預設 | 說明 |
|---|---|---|
| `MONTHLY_BUDGET_USD` | 90 | 每月軟上限（USD） |
| `BUDGET_RESET_DAY` | 26 | 每月重置日（台灣時間，Asia/Taipei），對齊 Console 發放額度的日期 |
| `DEFAULT_MODEL` | `claude-opus-5-5` | 預設模型 |
| `DEFAULT_EFFORT` | `medium` | 主要四段的 effort；鑑別診斷固定 high |

每次完成請求後，依實際 usage 估算花費，累計於該瀏覽器 `localStorage`（以計費週期為單位）。**這是每個瀏覽器各自的數字，並非全科室共用**；多人使用時，總花費可能超過單一瀏覽器顯示的值。

### 真正的硬上限在 Anthropic

Max 5x 方案會在每月 26 日發放 USD 100 的 API 促銷額度，**一個月內有效、用不完作廢**。購買餘額為 0 且 auto-reload 關閉時，額度用完 API 會直接拒絕請求，不會扣信用卡。

> **強烈警告：絕對不要開啟 auto-reload，也不要自行購買 credits**，除非你能接受 key 外洩被盜刷的風險（見下方安全取捨）。

## 費用（Opus 5.5 實測）

| 項目 | 每次費用 | 耗時 |
|---|---:|---:|
| 四個段落 | 約 USD 0.14–0.26（prompt cache 命中時較低） | 1–2 分鐘 |
| 鑑別診斷 | 約 USD 0.14–0.16 | 1–2 分鐘 |

USD 90／月約可處理 **300 份以上**病歷；改用 Sonnet 5.5 費用約減半。實際計費以 Anthropic 官方公告為準。輸出範例見 `samples/`（`sample-output-text.md`、`sample-output-image.md`、`sample-output-ddx.md`）。

## 安全取捨（請誠實評估後再採用）

| 面向 | 免後端版（預設） | Cloudflare Worker（進階） |
|---|---|---|
| API key 位置 | 加密後的密文公開在 repo，使用者瀏覽器內會解出明文 | 只存在 Worker secret，不進瀏覽器 |
| 知道密碼的人 | **可從瀏覽器取出完整 key**，之後可在別處自由使用 | 只拿得到存取密碼，無法取得 key |
| 離線暴力破解 | 密文公開，可離線猜密碼；PBKDF2 600,000 次只能增加成本 → 密碼須 **≥ 16 字、隨機** | 無密文可破解 |
| 金鑰外洩處置 | 換密碼無法讓已取得 key 者失效；須在 Console 建新 key、撤銷舊 key、重跑 `setup.html`、commit | 更換 secret 即可 |
| 速率限制 | 無共用速率限制 | 每 IP 每小時可限次 |
| 預算 | 僅各瀏覽器自行估算 | Durable Object 強一致、全科室共用 |
| 維運成本 | 近乎零 | 需 Cloudflare 帳號與部署 |

結論：免後端版適合「小型、彼此信任的科室」；人數變多或需要稽核時，請改用 Worker。

## 隱私與法規提醒

- **去識別化（PHI）**：貼上前請移除姓名、病歷號、床號、身分證號、電話、住址等可識別資訊，並依本院規範處理日期。圖片同樣須先遮蔽。
- **資料傳送**：病歷內容會從瀏覽器直接傳送至 Anthropic API。Anthropic 表示 API 資料預設不用於模型訓練，但政策與保存期限可能變動，請自行查閱最新條款。
- **院內規範**：使用前請確認院內規範允許將病歷內容傳送至第三方 API；必要時先取得院方核准。
- **草稿性質**：輸出僅供參考，不構成醫療決策。修改內容、Problem list 與 A&P 均須由執業醫師確認；系統提示已要求模型不得新增原文沒有的事實，但仍須逐字核對。
- **共用密碼**：知道密碼等同取得 API key，請勿外流、勿寫入 repo、勿在公用電腦勾選「記住」。

## 快速開始

管理者請照 **[DEPLOY.md](DEPLOY.md)** 逐步操作（約 10 分鐘）。摘要：

1. 於 Anthropic Console 建立 API key，確認 auto-reload 關閉。
2. 開啟 `setup.html`，輸入 key 與 ≥ 16 字密碼，產生密文。
3. 取代 `docs/secret.js`，`git commit` 並 `git push`。
4. 等約 1 分鐘，開啟網站，貼入病歷、輸入密碼即可使用。

## 使用方式

- **貼上文字**：貼入 `textarea` 或拖放 `.txt` / `.md`，送出前先去識別化；結果以串流即時顯示。
- **上傳圖片**：每次最多 4 張，前端縮至長邊 ≤ 1568 px 後送出。Claude 會先忠實轉錄，看不清的字標為 `[unclear]`，請務必核對轉錄內容。
- **設定抽屜（齒輪）**：選擇模型與 effort、清除已記住的密碼。
- **多輪比對**：同一頁連續送出多份紀錄會一併送出；頁面顯示目前紀錄數，「新病歷（清除對話）」可重置。
- **複製與下載**：每個程式碼框有「複製」鈕；整份結果可「複製 Markdown」或「下載 .md」。

## 專案結構

```
.
├─ README.md               ← 專案說明
├─ DEPLOY.md               ← 管理者部署步驟（免後端版 + Worker 進階選項）
├─ SPEC.md / RESEARCH.md   ← 早期規格與調研筆記（Worker 版）
├─ LICENSE                 ← MIT
├─ samples/                ← 去識別化的虛構病歷與輸出範例
├─ prompts/
│   ├─ system-prompt.md    ← 四段輸出的 system prompt（單一來源）
│   └─ ddx-prompt.md       ← 鑑別診斷 prompt（單一來源）
├─ scripts/
│   └─ build-prompts.mjs   ← 由 prompts/*.md 產生 docs/prompts.js 與 worker/src/prompt.ts
├─ docs/                   ← GitHub Pages 根目錄＝前端
│   ├─ index.html, app.js, style.css
│   ├─ config.js           ← 預算、模型等站台設定
│   ├─ secret.js           ← 加密後的 API key（只有密文）
│   ├─ crypto.js           ← WebCrypto 加解密（app.js 與 setup.html 共用）
│   ├─ setup.html          ← 管理者產生 secret.js 的工具
│   └─ prompts.js          ← 自動產生，請勿手改
└─ worker/                 ← （進階選項）Cloudflare Worker 後端
```

## 參考專案

未找到功能完全相同的開源專案，以下為各部分的參考來源（採用前請實際開 repo 確認維護狀況與授權）：

- [llmkit](https://github.com/smigolsmigol/llmkit)（MIT）：Cloudflare Workers 上的 AI gateway，預算「預留 → 結算」流程的主要參考（Worker 版）。
- [mrdear/cloudflare-ai-proxy](https://github.com/mrdear/cloudflare-ai-proxy)：最小化 Worker proxy 的結構與 CORS 寫法。
- [Pl4tt/OpenScribe](https://github.com/Pl4tt/OpenScribe)（MIT）：以 Claude/LLM 產生結構化病歷的 prompt 設計。
- [JustinHsu1019/MedPlan](https://github.com/JustinHsu1019/MedPlan)：SOAP 結構引導 LLM 產生 assessment 與 plan 的研究程式碼。
- [Sivan22/llm_ocr](https://github.com/Sivan22/llm_ocr)：靜態瀏覽器 app 結合 vision LLM 的圖文並排校對介面。
- [MEDEC](https://github.com/abachaa/MEDEC)：臨床 note 錯誤偵測與修正的 benchmark，可用於設計測試案例。

## 授權

本專案以 [MIT License](LICENSE) 釋出。
