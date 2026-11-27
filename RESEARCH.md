# GitHub 類似專案調查（2026/11/27）

> 由 Sonnet 以 WebSearch 完成。星數與最後 commit 日期在搜尋結果中大多看不到，採用前請實際開 repo 確認。

**結論**：沒有找到「貼英文住院病歷 → 文法修正 + problem list + A&P，靜態前端 + Worker proxy」完全相同的開源專案。只能拼湊各部分的參考。繁中查詢在 GitHub 上沒有直接命中。

## 候選清單

| # | 專案 | 類型 | 可借鏡 | 備註 |
|---|---|---|---|---|
| 1 | [Pl4tt/OpenScribe](https://github.com/Pl4tt/OpenScribe) | AI medical scribe（Whisper + Claude/LLM → 結構化病歷），MIT | 把內容轉成結構化 note 的 prompt、Claude 整合方式 | 重點是語音，不是修改既有文字 |
| 2 | [BirgerMoell/open-medical-scribe](https://birgermoell.github.io/open-medical-scribe/) | local-first，transcript → SOAP / H&P / Progress note | 多種 note 模板切換 UI；「草稿需醫師審閱」免責寫法 | |
| 3 | [ClinicianFOCUS/FreeScribe](https://github.com/ClinicianFOCUS/FreeScribe) | 本機 Whisper + LLM 產生 SOAP 的桌面工具 | 隱私導向設計、SOAP prompt | 非 web |
| 4 | [1984Doc/AI-Scribe](https://github.com/1984Doc/AI-Scribe) | Whisper + Kobold 產生 SOAP | prompt 參考 | 看似少維護 |
| 5 | [echotech/med-notes](https://github.com/echotech/med-notes)、[rodrigobressan/soapy](https://github.com/rodrigobressan/soapy) | SOAP note 產生器 | — | 疑似 demo 等級，低優先 |
| 6 | [JustinHsu1019/MedPlan](https://github.com/JustinHsu1019/MedPlan) | arXiv 論文程式碼：SOAP 結構引導 LLM 產生 assessment 與 plan（台灣團隊） | A&P 分步推理的 prompt 結構 | 研究程式碼，非產品級 UI |
| 7 | [smigolsmigol/llmkit](https://github.com/smigolsmigol/llmkit) | Cloudflare Workers 上的 AI gateway，MIT | **預算守門最佳參考**：Durable Object 做「預留估算花費 → 呼叫 → 結算實際用量」，避免併發重複花同一筆餘額；另有 auth、fallback、per-user 成本 | 功能很大，單頁工具只需借概念 |
| 8 | [mrdear/cloudflare-ai-proxy](https://github.com/mrdear/cloudflare-ai-proxy) | Worker proxy，Claude/OpenAI 風格 endpoint | 最小化 Worker proxy 結構、CORS | 無 budget |
| 9 | [blue-pen5805/llm-proxy-on-cloudflare-workers](https://github.com/blue-pen5805/llm-proxy-on-cloudflare-workers) | Workers LLM proxy | 對照用 | 細節未確認 |
| 10 | [tokenclaw](https://katrinalaszlo.github.io/tokenclaw/)、[agent-bill-guard](https://paprika-org.github.io/agent-bill-guard/) | 本機 proxy，per-key 日/週/月 USD 上限，超額回 429 | 預算設定項與 429 錯誤訊息設計 | 非 Cloudflare，個人小專案 |
| 11 | [Sivan22/llm_ocr](https://github.com/Sivan22/llm_ocr) | 靜態瀏覽器 app，vision LLM（含 Anthropic）做 OCR，GitHub Actions 部署 Pages | 圖片上傳 → vision → 圖文並排校對 UI | 使用者端 key，無 proxy |
| 12 | [swadhinbiswas/opengrammar](https://swadhinbiswas.github.io/opengrammar) | 自架文法檢查，後端可部署 Cloudflare/Vercel | 文法錯誤分類與 inline 標註格式 | 非醫療 |

## 非工具資源

- [MEDEC](https://github.com/abachaa/MEDEC)：臨床 note 錯誤偵測/修正 benchmark，可拿來設計測試案例。
- 台灣病歷書寫指引（drug.tzuchi.com.tw PDF）：電報式英文可接受，可寫進 prompt（不要把縮寫、電報體過度改成完整句）。

## 採用到本專案的決定

1. **預算守門**：採 llmkit 的「預留 → 結算」流程，用一個 Durable Object（強一致）而非 KV（最終一致會漏算）。已寫入 `SPEC.md` §5。
2. **Worker proxy 最小設計**：key 存 Worker secret、限制 Origin、固定 model 白名單與 max_tokens、不允許前端自訂 system prompt。
3. **Prompt 結構**：四段固定輸出；加「僅草稿、需醫師確認、不得新增原文沒有的事實」；保留電報體與縮寫。
4. **UI**：圖片直接走 Claude vision，不另做 OCR；轉錄文字先顯示再修改。
5. **隱私**：頁面固定提醒先去識別化（PHI）。
