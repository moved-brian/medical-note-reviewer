// 站台設定（免後端版）。改完 commit 推上 GitHub 即生效。
window.APP_CONFIG = {
  DEFAULT_MODEL: "claude-opus-5-5",   // 或 "claude-sonnet-5-5"
  DEFAULT_EFFORT: "medium",            // 主要四段；鑑別診斷固定 high
  MONTHLY_BUDGET_USD: 90,              // 每月軟上限（每個瀏覽器各自估算，非全科室共用）
  BUDGET_RESET_DAY: 26,                // 對齊 Anthropic Console 發放促銷額度的日期（台灣時間）
  MAX_IMAGES: 4
};
