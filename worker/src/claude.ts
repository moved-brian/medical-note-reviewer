import Anthropic from "@anthropic-ai/sdk";
import { costOf, type TokenUsage } from "./budget";
import { AP_PROMPT, DDX_PROMPT, SUMMARY_PROMPT, SYSTEM_PROMPT } from "./prompt";

export type Effort = "medium" | "high";
export type Mode = "review" | "ap" | "ddx" | "summary";
const MODE_PROMPTS: Record<Exclude<Mode, "review">, string> = { ap: AP_PROMPT, ddx: DDX_PROMPT, summary: SUMMARY_PROMPT };
export type ErrorCode =
  | "unauthorized"
  | "bad_request"
  | "budget_exceeded"
  | "rate_limited"
  | "refusal"
  | "upstream"
  | "internal";

export interface ReviewRequest {
  model: string;
  effort: Effort;
  mode: Mode;
  messages: Anthropic.Beta.BetaMessageParam[];
}

export interface UsageSummary {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  cost_usd: number;
}

export interface ReviewResult {
  stopReason: string | null;
  usage: UsageSummary;
}

const MAX_TOKENS = 16000;

const encoder = new TextEncoder();

/** SSE 框架：`event: <name>\ndata: <json>\n\n` */
export function sseEvent(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export class ReviewError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** 把 SDK 的 typed errors 對應到 SPEC 的 error code（由最具體到最一般）。 */
export function mapError(err: unknown): { code: ErrorCode; message: string } {
  if (err instanceof ReviewError) {
    return { code: err.code, message: err.message };
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { code: "upstream", message: "Anthropic API 速率限制或額度上限（429），請稍後再試。" };
  }
  if (err instanceof Anthropic.AuthenticationError) {
    return { code: "upstream", message: "Anthropic API 金鑰無效（401），請管理者檢查 ANTHROPIC_API_KEY。" };
  }
  if (err instanceof Anthropic.BadRequestError) {
    return { code: "upstream", message: `Anthropic API 拒絕請求（400）：${err.message}` };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    // APIConnectionError 在 TS SDK 是 APIError 的子類，必須先於 APIError 檢查
    return { code: "upstream", message: "無法連線到 Anthropic API，請稍後再試。" };
  }
  if (err instanceof Anthropic.APIError) {
    const status = err.status ?? "?";
    return { code: "upstream", message: `Anthropic API 錯誤（${status}）：${err.message}` };
  }
  return { code: "internal", message: err instanceof Error ? err.message : "未知錯誤" };
}

/** 串流結束後計算費用。有 server-side fallback 時 usage.iterations 是逐次嘗試的真實來源。 */
function summarizeUsage(msg: Anthropic.Beta.BetaMessage, requestedModel: string): UsageSummary {
  const u = msg.usage;
  const iterations = u.iterations ?? [];
  let cost = 0;
  if (iterations.length > 0) {
    for (const it of iterations) {
      const model = "model" in it ? (it.model as string | null) : msg.model;
      cost += costOf(it as TokenUsage, model, requestedModel);
    }
  } else {
    cost = costOf(u, msg.model, requestedModel);
  }
  return {
    input_tokens: u.input_tokens,
    output_tokens: u.output_tokens,
    cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
    cost_usd: Math.round(cost * 1e6) / 1e6,
  };
}

/**
 * 呼叫 Claude（streaming），每段文字呼叫 onText。
 * 回傳 final message 的 stop_reason 與費用；若拒答（refusal）照樣回傳，由呼叫端決定送 error。
 */
export async function streamReview(
  apiKey: string,
  req: ReviewRequest,
  onText: (text: string) => Promise<void>,
  signal: AbortSignal,
  out: { partialUsage?: UsageSummary } = {},
): Promise<ReviewResult> {
  const client = new Anthropic({ apiKey });

  const stream = client.beta.messages.stream(
    {
      model: req.model,
      max_tokens: MAX_TOKENS,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: req.effort },
      // 主 prompt 固定且有快取；鑑別診斷模式再附加第二個 block（不影響前綴快取）
      system:
        req.mode === "review"
          ? [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }]
          : [
              { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
              { type: "text", text: MODE_PROMPTS[req.mode] },
            ],
      messages: req.messages,
    },
    { signal },
  );

  try {
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        await onText(event.delta.text);
      }
    }
  } catch (err) {
    // 串流中途失敗：若已收到 message_start，記下已計費的部分用量，讓呼叫端照實結算
    const snapshot = stream.currentMessage;
    if (snapshot && snapshot.usage.input_tokens + snapshot.usage.output_tokens > 0) {
      out.partialUsage = summarizeUsage(snapshot, req.model);
    }
    stream.abort();
    throw err;
  }

  const final = await stream.finalMessage();
  return { stopReason: final.stop_reason, usage: summarizeUsage(final, req.model) };
}
