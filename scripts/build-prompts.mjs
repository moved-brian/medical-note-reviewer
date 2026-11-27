// 由 prompts/*.md（單一來源）產生：
//   docs/prompts.js        — 瀏覽器用（免後端版）
//   worker/src/prompt.ts   — Cloudflare Worker 用（進階選項）
// 執行：node scripts/build-prompts.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");

const system = read("prompts/system-prompt.md");
const ddx = read("prompts/ddx-prompt.md");
const ap = read("prompts/ap-prompt.md");
const summary = read("prompts/summary-prompt.md");

const header = "// 由 scripts/build-prompts.mjs 自動產生，請勿直接編輯；要改 prompt 請改 prompts/*.md\n";

writeFileSync(
  join(root, "docs/prompts.js"),
  header +
    "window.PROMPTS = {\n" +
    `  SYSTEM: ${JSON.stringify(system)},\n` +
    `  AP: ${JSON.stringify(ap)},\n` +
    `  DDX: ${JSON.stringify(ddx)},\n` +
    `  SUMMARY: ${JSON.stringify(summary)}\n` +
    "};\n",
  "utf8",
);

writeFileSync(
  join(root, "worker/src/prompt.ts"),
  header +
    "/**\n * System prompt。此字串必須保持逐位元組固定（不可插入日期、UUID 等），否則 prompt caching 會失效。\n */\n" +
    `export const SYSTEM_PROMPT = ${JSON.stringify(system)};\n\n` +
    "/** 各附加模式的 system block，放在 SYSTEM_PROMPT 之後、不加 cache_control。 */\n" +
    `export const AP_PROMPT = ${JSON.stringify(ap)};\n` +
    `export const DDX_PROMPT = ${JSON.stringify(ddx)};\n` +
    `export const SUMMARY_PROMPT = ${JSON.stringify(summary)};\n`,
  "utf8",
);

console.log(`prompts built: system ${system.length}, ap ${ap.length}, ddx ${ddx.length}, summary ${summary.length} chars`);
