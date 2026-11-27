# Worker（後端）

Cloudflare Worker + Durable Object，代理呼叫 Claude API，並以 Durable Object 強一致累計花費（每月預算上限預設 USD 90，每月 26 日重置）。
完整規格見專案根目錄 `SPEC.md` §4–§6。

## 指令

```bash
npm install                                   # 安裝相依套件
cp .dev.vars.example .dev.vars                # 本機秘密（填入 ANTHROPIC_API_KEY、ACCESS_TOKEN）
npx wrangler dev                              # 本機開發，預設 http://127.0.0.1:8787
npx tsc --noEmit                              # 型別檢查

npx wrangler secret put ANTHROPIC_API_KEY     # 正式環境秘密
npx wrangler secret put ACCESS_TOKEN
npx wrangler deploy                           # 部署
```

部署前請把 `wrangler.toml` 中 `ALLOWED_ORIGINS` 的 `YOUR_USER` 換成你的 GitHub 帳號。
**另請在 Anthropic Console 設定 spend limit 作為第二道保險。**

## 環境變數 / 綁定

| 名稱 | 類型 | 預設 | 說明 |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | secret | — | Anthropic API 金鑰 |
| `ACCESS_TOKEN` | secret | — | 同事共用密碼（`Authorization: Bearer <token>`） |
| `BUDGET_USD` | var | `90` | 每月預算上限（USD） |
| `BUDGET_RESET_DAY` | var | `26` | 每月重置日（1–31） |
| `BUDGET_TZ_OFFSET_HOURS` | var | `8` | 重置日採用的時區（小時） |
| `ALLOWED_ORIGINS` | var | `https://YOUR_USER.github.io,http://localhost:*,http://127.0.0.1:*` | CORS 允許來源，逗號分隔，支援 `*` |
| `RATE_LIMIT_PER_HOUR` | var | `30` | 每 IP 每小時 `/api/review` 次數上限 |
| `DEFAULT_MODEL` | var | `claude-opus-5-5` | 預設模型（另可選 `claude-sonnet-5-5`） |
| `BUDGET` | Durable Object | class `BudgetCounter`（SQLite） | 單一實例 `global`，存花費、預留、速率限制 |

## API 摘要

- `OPTIONS *`：CORS preflight（204）。
- `GET /api/status` → `{spent_usd, budget_usd, remaining_usd, disabled, period_start, period_end, reset_day, default_model, models}`（spent_usd 為本月累計）
- `POST /api/review`，body：`{model?, effort?: "medium"|"high", messages: [...]}`
  - 驗證：最後一筆為 `user`、≤ 20 筆、≤ 4 張圖（jpeg/png/webp/gif，base64 ≤ 5 MB）、對話文字總長 ≤ 120,000 字元。
- `mode`："review"（預設，四段）或 "ddx"（鑑別診斷：附加 `DDX_PROMPT`、effort 強制 high）。`effort` 預設 "medium"。
  - 串流開始前的錯誤回 JSON：`400 bad_request`、`401 unauthorized`、`402 budget_exceeded`、`429 rate_limited`。

### SSE 合約（`Content-Type: text/event-stream`）

每個事件格式為 `event: <名稱>\ndata: <JSON>\n\n`：

| event | data |
|---|---|
| `delta` | `{"text":"..."}`：文字片段，依序 append |
| `usage` | `{"input_tokens","output_tokens","cache_read_input_tokens","cache_creation_input_tokens","cost_usd","spent_usd","budget_usd","period_end"}`：結束時一次 |
| `done` | `{"stop_reason":"end_turn"}`：正常結束 |
| `error` | `{"code","message"}`：`refusal`、`upstream`、`internal`；之後連線關閉 |

正常順序：`delta`… → `usage` → `done`。拒答：`delta`…（可能為零）→ `usage` → `error(refusal)`。
上游錯誤：`error(upstream)`（無 `usage`）。
