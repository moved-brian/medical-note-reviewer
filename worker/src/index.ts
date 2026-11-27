import type Anthropic from "@anthropic-ai/sdk";
import { BudgetCounter, MODELS, estimateCost, type Env } from "./budget";
import { mapError, sseEvent, streamReview, type Effort, type ErrorCode, type Mode, type UsageSummary } from "./claude";
import { AP_PROMPT, DDX_PROMPT, SUMMARY_PROMPT, SYSTEM_PROMPT } from "./prompt";
import { currentPeriod, daysUntil, type Period } from "./period";

export { BudgetCounter };

/* ------------------------------------------------------------------ */
/* 常數（SPEC §4.4）                                                    */
/* ------------------------------------------------------------------ */

const MAX_MESSAGES = 20;
const MAX_IMAGES = 4;
const MAX_IMAGE_BASE64_CHARS = 5 * 1024 * 1024;
const MAX_TEXT_CHARS = 120_000;
const MAX_BODY_BYTES = 24 * 1024 * 1024;
const IMAGE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number];

/* ------------------------------------------------------------------ */
/* CORS                                                                 */
/* ------------------------------------------------------------------ */

function escapeRegex(s: string): string {
  return s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

function originAllowed(origin: string, allowed: string): boolean {
  for (const raw of allowed.split(",")) {
    const pattern = raw.trim();
    if (!pattern) continue;
    if (pattern === "*") return true;
    if (!pattern.includes("*")) {
      if (pattern === origin) return true;
      continue;
    }
    // 支援 http://localhost:* 這類萬用字元（* 不跨越 "/"）
    const re = new RegExp("^" + pattern.split("*").map(escapeRegex).join("[^/]*") + "$");
    if (re.test(origin)) return true;
  }
  return false;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin");
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && originAllowed(origin, env.ALLOWED_ORIGINS ?? "")) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function json(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors },
  });
}

function errorJson(status: number, code: ErrorCode, message: string, cors: Record<string, string>): Response {
  return json(status, { error: { code, message } }, cors);
}

/* ------------------------------------------------------------------ */
/* Auth                                                                 */
/* ------------------------------------------------------------------ */

async function tokenMatches(provided: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function authorized(request: Request, env: Env): Promise<boolean> {
  if (!env.ACCESS_TOKEN) return false;
  const header = request.headers.get("Authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) return false;
  return tokenMatches(m[1].trim(), env.ACCESS_TOKEN);
}

/* ------------------------------------------------------------------ */
/* 設定                                                                 */
/* ------------------------------------------------------------------ */

function numVar(v: string | undefined, def: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
}

function defaultModel(env: Env): string {
  const m = env.DEFAULT_MODEL ?? "";
  return (MODELS as readonly string[]).includes(m) ? m : "claude-opus-5-5";
}

function budgetStub(env: Env) {
  return env.BUDGET.get(env.BUDGET.idFromName("global"));
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

function budgetPeriod(env: Env): Period {
  return currentPeriod(new Date(), numVar(env.BUDGET_RESET_DAY, 26), numVar(env.BUDGET_TZ_OFFSET_HOURS, 8));
}

/* ------------------------------------------------------------------ */
/* 請求驗證（SPEC §4.4）                                                */
/* ------------------------------------------------------------------ */

interface Validated {
  model: string;
  effort: Effort;
  mode: Mode;
  messages: Anthropic.Beta.BetaMessageParam[];
  textChars: number;
  imageCount: number;
}

class BadRequest extends Error {}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validate(body: unknown, env: Env): Validated {
  if (!isObj(body)) throw new BadRequest("請求內容必須是 JSON 物件。");

  let model = defaultModel(env);
  if (body.model !== undefined && body.model !== null) {
    if (typeof body.model !== "string" || !(MODELS as readonly string[]).includes(body.model)) {
      throw new BadRequest(`model 只接受：${MODELS.join(", ")}`);
    }
    model = body.model;
  }

  let effort: Effort = "medium";
  if (body.effort !== undefined && body.effort !== null) {
    if (body.effort !== "medium" && body.effort !== "high") {
      throw new BadRequest('effort 只接受 "medium" 或 "high"。');
    }
    effort = body.effort;
  }

  let mode: Mode = "review";
  if (body.mode !== undefined && body.mode !== null) {
    if (body.mode !== "review" && body.mode !== "ap" && body.mode !== "ddx" && body.mode !== "summary") {
      throw new BadRequest('mode 只接受 "review"、"ap"、"ddx" 或 "summary"。');
    }
    mode = body.mode;
  }
  // A&P 與鑑別診斷屬臨床推理，固定用 high；summary 用 medium
  if (mode === "ap" || mode === "ddx") effort = "high";
  if (mode === "summary") effort = "medium";

  const raw = body.messages;
  if (!Array.isArray(raw) || raw.length === 0) throw new BadRequest("messages 必須是非空陣列。");
  if (raw.length > MAX_MESSAGES) throw new BadRequest(`messages 最多 ${MAX_MESSAGES} 筆。`);

  let textChars = 0;
  let imageCount = 0;
  const messages: Anthropic.Beta.BetaMessageParam[] = [];

  raw.forEach((m: unknown, i: number) => {
    if (!isObj(m)) throw new BadRequest(`messages[${i}] 格式錯誤。`);
    const role = m.role;
    if (role !== "user" && role !== "assistant") {
      throw new BadRequest(`messages[${i}].role 必須是 user 或 assistant。`);
    }
    if (i === 0 && role !== "user") throw new BadRequest("第一筆訊息必須是 user。");

    const content = m.content;
    if (typeof content === "string") {
      if (!content.trim()) throw new BadRequest(`messages[${i}].content 不可為空。`);
      textChars += content.length;
      messages.push({ role, content });
      return;
    }
    if (!Array.isArray(content) || content.length === 0) {
      throw new BadRequest(`messages[${i}].content 必須是字串或非空陣列。`);
    }

    // 只挑出允許的欄位重建 block，不把前端送來的其他欄位（如 cache_control）轉給 Anthropic
    const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
    content.forEach((b: unknown, j: number) => {
      const where = `messages[${i}].content[${j}]`;
      if (!isObj(b)) throw new BadRequest(`${where} 格式錯誤。`);
      if (b.type === "text") {
        if (typeof b.text !== "string") throw new BadRequest(`${where}.text 必須是字串。`);
        textChars += b.text.length;
        if (b.text.trim().length > 0) blocks.push({ type: "text", text: b.text });
        return;
      }
      if (b.type === "image") {
        if (role !== "user") throw new BadRequest(`${where}：圖片只能放在 user 訊息。`);
        const src = b.source;
        if (!isObj(src) || src.type !== "base64") throw new BadRequest(`${where}.source 必須是 base64。`);
        if (
          typeof src.media_type !== "string" ||
          !(IMAGE_MEDIA_TYPES as readonly string[]).includes(src.media_type)
        ) {
          throw new BadRequest(`${where}.source.media_type 只接受 ${IMAGE_MEDIA_TYPES.join(", ")}。`);
        }
        if (typeof src.data !== "string" || src.data.length === 0) {
          throw new BadRequest(`${where}.source.data 不可為空。`);
        }
        if (src.data.length > MAX_IMAGE_BASE64_CHARS) throw new BadRequest(`${where}：圖片 base64 超過 5 MB。`);
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(src.data)) {
          throw new BadRequest(`${where}：base64 格式錯誤（請勿包含 data: 前綴）。`);
        }
        imageCount += 1;
        blocks.push({
          type: "image",
          source: { type: "base64", media_type: src.media_type as ImageMediaType, data: src.data },
        });
        return;
      }
      throw new BadRequest(`${where}.type 只接受 text 或 image。`);
    });
    if (blocks.length === 0) throw new BadRequest(`messages[${i}] 沒有有效內容。`);
    messages.push({ role, content: blocks });
  });

  if (messages[messages.length - 1].role !== "user") throw new BadRequest("messages 最後一筆必須是 user。");
  if (imageCount > MAX_IMAGES) throw new BadRequest(`每次請求最多 ${MAX_IMAGES} 張圖片。`);
  if (textChars > MAX_TEXT_CHARS) throw new BadRequest(`文字總長超過 ${MAX_TEXT_CHARS} 字元。`);

  return { model, effort, mode, messages, textChars, imageCount };
}

/* ------------------------------------------------------------------ */
/* Handlers                                                             */
/* ------------------------------------------------------------------ */

async function handleStatus(env: Env, cors: Record<string, string>): Promise<Response> {
  const budget = numVar(env.BUDGET_USD, 100);
  const period = budgetPeriod(env);
  const { spent_usd } = await budgetStub(env).status(period.key);
  return json(
    200,
    {
      spent_usd: round4(spent_usd),
      budget_usd: budget,
      remaining_usd: round4(Math.max(0, budget - spent_usd)),
      disabled: spent_usd >= budget,
      period_start: period.start,
      period_end: period.end,
      reset_day: numVar(env.BUDGET_RESET_DAY, 26),
      default_model: defaultModel(env),
      models: [...MODELS],
    },
    cors,
  );
}

async function handleReview(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Record<string, string>,
): Promise<Response> {
  const len = Number(request.headers.get("Content-Length") ?? "0");
  if (len > MAX_BODY_BYTES) return errorJson(413, "bad_request", "請求內容過大。", cors);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorJson(400, "bad_request", "請求內容不是有效的 JSON。", cors);
  }

  let v: Validated;
  try {
    v = validate(body, env);
  } catch (e) {
    if (e instanceof BadRequest) return errorJson(400, "bad_request", e.message, cors);
    throw e;
  }

  if (!env.ANTHROPIC_API_KEY) {
    return errorJson(500, "internal", "伺服器未設定 ANTHROPIC_API_KEY。", cors);
  }

  const budgetUsd = numVar(env.BUDGET_USD, 100);
  const period = budgetPeriod(env);
  const stub = budgetStub(env);
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const extraLen = { review: 0, ap: AP_PROMPT.length, ddx: DDX_PROMPT.length, summary: SUMMARY_PROMPT.length }[v.mode];
  const estimate = estimateCost(v.textChars + SYSTEM_PROMPT.length + extraLen, v.imageCount, v.model);

  const r = await stub.reserve({
    ip,
    period: period.key,
    estimate,
    budgetUsd,
    rateLimitPerHour: numVar(env.RATE_LIMIT_PER_HOUR, 30),
  });
  if (!r.ok) {
    if (r.code === "rate_limited") {
      return errorJson(429, "rate_limited", "此 IP 一小時內的請求次數已達上限，請稍後再試。", cors);
    }
    const resetNote = `${daysUntil(period.end)} 天後（${period.end.slice(0, 10)}）重置`;
    const msg =
      r.spent_usd >= budgetUsd
        ? `本月預算已用完（已用 $${r.spent_usd.toFixed(2)} / $${budgetUsd}），${resetNote}。`
        : `本月剩餘預算不足以處理此請求（已用 $${r.spent_usd.toFixed(2)}，預留中 $${r.reserved_usd.toFixed(2)} / $${budgetUsd}），${resetNote}。`;
    return errorJson(402, "budget_exceeded", msg, cors);
  }
  const reservationId = r.reservationId;

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const abort = new AbortController();
  let clientGone = false;

  const send = async (event: string, data: unknown): Promise<void> => {
    if (clientGone) return;
    try {
      await writer.write(sseEvent(event, data));
    } catch {
      // 前端中斷連線：停止向 Anthropic 繼續生成
      clientGone = true;
      abort.abort();
    }
  };

  const run = async (): Promise<void> => {
    let settled = false;
    const out: { partialUsage?: UsageSummary } = {};
    try {
      const result = await streamReview(
        env.ANTHROPIC_API_KEY,
        v,
        (text) => send("delta", { text }),
        abort.signal,
        out,
      );
      const after = await stub.settle(reservationId, result.usage.cost_usd, period.key);
      settled = true;
      await send("usage", {
        ...result.usage,
        spent_usd: round4(after.spent_usd),
        budget_usd: budgetUsd,
        period_end: period.end,
      });
      if (result.stopReason === "refusal") {
        await send("error", {
          code: "refusal",
          message: "Claude 拒絕處理此內容（fallback 模型亦拒答）。請確認內容已去識別化，或調整後再試。",
        });
      } else {
        await send("done", { stop_reason: result.stopReason ?? "end_turn" });
      }
    } catch (err) {
      if (!settled) {
        try {
          if (out.partialUsage && out.partialUsage.cost_usd > 0) {
            // 串流中途失敗但已有計費用量：照實結算，避免低估花費
            await stub.settle(reservationId, out.partialUsage.cost_usd, period.key);
          } else {
            await stub.release(reservationId, period.key);
          }
          settled = true;
        } catch (e) {
          console.error("budget release failed", e);
        }
      }
      if (!clientGone) {
        const mapped = mapError(err);
        console.error("review failed", mapped.code, mapped.message);
        await send("error", mapped);
      }
    } finally {
      if (!settled) {
        // 保險：釋放預留（DO alarm 也會在 10 分鐘後清掉未結算的預留）
        await stub.release(reservationId, period.key).catch(() => undefined);
      }
      try {
        await writer.close();
      } catch {
        /* already closed */
      }
    }
  };

  ctx.waitUntil(run());

  return new Response(readable, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
      ...cors,
    },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = corsHeaders(request, env);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (!(await authorized(request, env))) {
        return errorJson(401, "unauthorized", "存取密碼錯誤或未提供（Authorization: Bearer <ACCESS_TOKEN>）。", cors);
      }
      if (url.pathname === "/api/status") {
        if (request.method !== "GET") return errorJson(405, "bad_request", "請使用 GET。", cors);
        return await handleStatus(env, cors);
      }
      if (url.pathname === "/api/review") {
        if (request.method !== "POST") return errorJson(405, "bad_request", "請使用 POST。", cors);
        return await handleReview(request, env, ctx, cors);
      }
      return errorJson(404, "bad_request", "找不到此路徑。", cors);
    } catch (err) {
      console.error("unhandled", err);
      return errorJson(500, "internal", "伺服器內部錯誤。", cors);
    }
  },
} satisfies ExportedHandler<Env>;
