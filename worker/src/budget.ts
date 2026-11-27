import { DurableObject } from "cloudflare:workers";

export interface Env {
  ANTHROPIC_API_KEY: string;
  ACCESS_TOKEN: string;
  BUDGET_USD?: string;
  /** 每月預算重置日（1–31），預設 26 */
  BUDGET_RESET_DAY?: string;
  /** 重置日的時區（小時），預設 8（台灣） */
  BUDGET_TZ_OFFSET_HOURS?: string;
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_PER_HOUR?: string;
  DEFAULT_MODEL?: string;
  BUDGET: DurableObjectNamespace<BudgetCounter>;
}

/* ------------------------------------------------------------------ */
/* 定價表（SPEC §5，USD / 1M tokens；cache write = input × 1.25）        */
/* ------------------------------------------------------------------ */

export const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"] as const;
export type ModelId = (typeof MODELS)[number];

interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

export const PRICING: Record<string, Price> = {
  "claude-opus-5-5": { input: 4.0, output: 20.0, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2.0, output: 10.0, cacheRead: 0.1 },
  // 以下不在可選清單，只用於 server-side fallback 改由其他模型回答時計價
  "claude-opus-4-8": { input: 5.0, output: 25.0, cacheRead: 0.5 },
  "claude-opus-5": { input: 5.0, output: 25.0, cacheRead: 0.5 },
};

/** 未知模型時採用最貴的價格，寧可高估。 */
function priceFor(model: string | null | undefined, fallbackModel: string): Price {
  if (model && PRICING[model]) return PRICING[model];
  if (PRICING[fallbackModel]) return PRICING[fallbackModel];
  return { input: 5.0, output: 25.0, cacheRead: 0.5 };
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export function costOf(usage: TokenUsage, model: string | null | undefined, requestedModel: string): number {
  const p = priceFor(model, requestedModel);
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  return (
    (usage.input_tokens * p.input +
      usage.output_tokens * p.output +
      cacheRead * p.cacheRead +
      cacheWrite * p.input * 1.25) /
    1_000_000
  );
}

export const ESTIMATE_OUTPUT_TOKENS = 8000;
/** 每張圖片的估計 input tokens（長邊 1568 px 約 1,600 tokens）。 */
export const ESTIMATE_TOKENS_PER_IMAGE = 1600;

/** SPEC §5：輸入字元數 / 4 估 input tokens + 固定 8,000 output tokens。 */
export function estimateCost(inputChars: number, imageCount: number, model: string): number {
  const p = priceFor(model, model);
  const inputTokens = Math.ceil(inputChars / 4) + imageCount * ESTIMATE_TOKENS_PER_IMAGE;
  return (inputTokens * p.input + ESTIMATE_OUTPUT_TOKENS * p.output) / 1_000_000;
}

/* ------------------------------------------------------------------ */
/* Durable Object                                                       */
/* ------------------------------------------------------------------ */

const RESERVATION_TTL_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export interface ReserveInput {
  ip: string;
  /** 預算週期鍵（見 period.ts），花費依週期分開累計 */
  period: string;
  estimate: number;
  budgetUsd: number;
  rateLimitPerHour: number;
}

export type ReserveResult =
  | { ok: true; reservationId: string; spent_usd: number; reserved_usd: number }
  | { ok: false; code: "budget_exceeded" | "rate_limited"; spent_usd: number; reserved_usd: number };

export interface BudgetStatus {
  spent_usd: number;
  reserved_usd: number;
}

/**
 * 單一實例（id "global"）。SQLite storage：
 *   meta(key, value)             — spent:<period>（每個預算週期各自累計）
 *   reservations(id, amount, created_at, period)
 *   ratelimit(key, count, hour)  — key = "ratelimit:<ip>:<hour>"
 * DO 的 input/output gate 保證每個方法內的同步 SQL 不會與其他請求交錯，因此 reserve 是原子的。
 */
export class BudgetCounter extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value REAL NOT NULL)`);
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, amount REAL NOT NULL, created_at INTEGER NOT NULL, period TEXT NOT NULL DEFAULT '')`,
    );
    // 舊版資料表沒有 period 欄位時補上（已存在則忽略錯誤）
    try {
      this.sql.exec(`ALTER TABLE reservations ADD COLUMN period TEXT NOT NULL DEFAULT ''`);
    } catch {
      /* column already exists */
    }
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS ratelimit (key TEXT PRIMARY KEY, count INTEGER NOT NULL, hour INTEGER NOT NULL)`,
    );
  }

  private spent(period: string): number {
    const row = this.sql
      .exec<{ value: number }>(`SELECT value FROM meta WHERE key = ?`, `spent:${period}`)
      .toArray()[0];
    return row ? row.value : 0;
  }

  private reserved(period: string): number {
    const row = this.sql
      .exec<{ total: number | null }>(`SELECT SUM(amount) AS total FROM reservations WHERE period = ?`, period)
      .toArray()[0];
    return row?.total ?? 0;
  }

  private addSpent(period: string, amount: number): number {
    const next = this.spent(period) + amount;
    this.sql.exec(
      `INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      `spent:${period}`,
      next,
    );
    return next;
  }

  private async ensureAlarm(): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null) {
      await this.ctx.storage.setAlarm(Date.now() + RESERVATION_TTL_MS);
    }
  }

  async status(period: string): Promise<BudgetStatus> {
    return { spent_usd: this.spent(period), reserved_usd: this.reserved(period) };
  }

  async reserve(input: ReserveInput): Promise<ReserveResult> {
    const now = Date.now();
    const hour = Math.floor(now / HOUR_MS);
    const spent = this.spent(input.period);
    const reserved = this.reserved(input.period);

    // 1. 預算（已用完或加上預留會超過）
    if (spent >= input.budgetUsd || spent + reserved + input.estimate > input.budgetUsd) {
      return { ok: false, code: "budget_exceeded", spent_usd: spent, reserved_usd: reserved };
    }

    // 2. 速率限制（每 IP 每小時）
    const key = `ratelimit:${input.ip}:${hour}`;
    const row = this.sql.exec<{ count: number }>(`SELECT count FROM ratelimit WHERE key = ?`, key).toArray()[0];
    const count = row?.count ?? 0;
    if (count >= input.rateLimitPerHour) {
      return { ok: false, code: "rate_limited", spent_usd: spent, reserved_usd: reserved };
    }
    this.sql.exec(
      `INSERT INTO ratelimit (key, count, hour) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1`,
      key,
      hour,
    );

    // 3. 預留
    const id = crypto.randomUUID();
    this.sql.exec(
      `INSERT INTO reservations (id, amount, created_at, period) VALUES (?, ?, ?, ?)`,
      id,
      input.estimate,
      now,
      input.period,
    );
    await this.ensureAlarm();
    return { ok: true, reservationId: id, spent_usd: spent, reserved_usd: reserved + input.estimate };
  }

  /**
   * 扣掉預留、加上實際花費。花費記在「預留時」的週期（跨越重置時刻的請求算在舊週期）；
   * 即使預留已被 alarm 清掉，仍以呼叫端提供的週期把實際花費記上。
   */
  async settle(reservationId: string, actualCost: number, period: string): Promise<BudgetStatus> {
    const row = this.sql
      .exec<{ period: string }>(`SELECT period FROM reservations WHERE id = ?`, reservationId)
      .toArray()[0];
    const p = row?.period || period;
    this.sql.exec(`DELETE FROM reservations WHERE id = ?`, reservationId);
    const spent = this.addSpent(p, Math.max(0, actualCost));
    return { spent_usd: spent, reserved_usd: this.reserved(p) };
  }

  async release(reservationId: string, period: string): Promise<BudgetStatus> {
    this.sql.exec(`DELETE FROM reservations WHERE id = ?`, reservationId);
    return { spent_usd: this.spent(period), reserved_usd: this.reserved(period) };
  }

  /** 清掉超過 10 分鐘未結算的預留，以及過期的速率限制計數。 */
  async alarm(): Promise<void> {
    const now = Date.now();
    this.sql.exec(`DELETE FROM reservations WHERE created_at < ?`, now - RESERVATION_TTL_MS);
    this.sql.exec(`DELETE FROM ratelimit WHERE hour < ?`, Math.floor(now / HOUR_MS) - 1);
    const left = this.sql
      .exec<{ oldest: number | null }>(`SELECT MIN(created_at) AS oldest FROM reservations`)
      .toArray()[0];
    if (left?.oldest != null) {
      await this.ctx.storage.setAlarm(left.oldest + RESERVATION_TTL_MS + 1000);
    }
  }
}
