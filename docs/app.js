"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const CFG = Object.assign(
    { DEFAULT_MODEL: "claude-opus-5-5", DEFAULT_EFFORT: "medium", MONTHLY_BUDGET_USD: 90, BUDGET_RESET_DAY: 26, MAX_IMAGES: 4 },
    window.APP_CONFIG || {},
  );
  const LS = { model: "model", effort: "effort", pw: "shared_pw" };
  const SS = { pw: "shared_pw" };
  const hasMd = typeof window.marked !== "undefined" && typeof window.DOMPurify !== "undefined";
  const PROMPTS = window.PROMPTS || {};
  const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
  const MAX_TOKENS = 16000;
  const MODELS = ["claude-opus-5-5", "claude-sonnet-5-5"];

  // USD / 1M tokens；cache write = input × 1.25。fallback 模型只用於計價
  const PRICING = {
    "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
    "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
    "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
    "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  };

  // ---------- state ----------
  const state = {
    messages: [],      // Anthropic-style messages
    images: [],        // {data, media_type, url}
    history: [],       // prior results, shown collapsed
    currentMd: "",
    extras: { ap: "", ddx: "", summary: "" },   // 按鈕式附加段落
    streaming: false,
    budgetOver: false,
    abort: null,
    apiKey: null,      // 解密後的金鑰，只放記憶體
  };

  // ---------- helpers ----------
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function toast(msg, type) {
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.textContent = msg;
    $("toasts").appendChild(el);
    setTimeout(() => el.remove(), type === "error" ? 7000 : 3500);
  }
  function money(n, d) { return "$" + Number(n).toFixed(d == null ? 2 : d); }
  function model() { const m = lsGet(LS.model); return MODELS.includes(m) ? m : CFG.DEFAULT_MODEL; }
  function effort() { const e = lsGet(LS.effort); return e === "high" || e === "medium" ? e : CFG.DEFAULT_EFFORT; }

  // ---------- markdown ----------
  function renderInto(el, md) {
    if (!hasMd) {
      el.innerHTML = "";
      const pre = document.createElement("pre");
      pre.textContent = md;
      el.appendChild(pre);
      return;
    }
    el.innerHTML = DOMPurify.sanitize(marked.parse(md, { gfm: true, breaks: false }));
    el.querySelectorAll("table").forEach((t) => {
      const w = document.createElement("div");
      w.className = "tbl-wrap";
      t.parentNode.insertBefore(w, t);
      w.appendChild(t);
    });
    el.querySelectorAll("pre").forEach((pre) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "copy-btn";
      b.textContent = "複製";
      b.addEventListener("click", async () => {
        const code = pre.querySelector("code");
        const ok = await copyText((code || pre).textContent);
        b.textContent = ok ? "已複製" : "複製失敗";
        setTimeout(() => (b.textContent = "複製"), 1500);
      });
      pre.appendChild(b);
    });
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy"); ta.remove(); return ok;
      } catch (e2) { return false; }
    }
  }

  // ---------- budget（每個瀏覽器各自估算；週期每月 BUDGET_RESET_DAY 日 00:00 台灣時間重置）----------
  const TZ = 8;
  function clampDay(y, m, d) { const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return Math.min(Math.max(1, d), last); }
  function localMidnightUtc(y, m, d) { return new Date(Date.UTC(y, m, clampDay(y, m, d)) - TZ * 3600e3); }
  function currentPeriod(now) {
    const day = Math.min(31, Math.max(1, Number(CFG.BUDGET_RESET_DAY) || 1));
    const local = new Date(now.getTime() + TZ * 3600e3);
    const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
    let start, end;
    if (d >= clampDay(y, m, day)) { start = localMidnightUtc(y, m, day); end = localMidnightUtc(y, m + 1, day); }
    else { start = localMidnightUtc(y, m - 1, day); end = localMidnightUtc(y, m, day); }
    const sl = new Date(start.getTime() + TZ * 3600e3);
    const key = sl.getUTCFullYear() + "-" + String(sl.getUTCMonth() + 1).padStart(2, "0") + "-" + String(sl.getUTCDate()).padStart(2, "0");
    return { key, end };
  }
  function spentThisPeriod() { const p = currentPeriod(new Date()); return Number(lsGet("spent:" + p.key)) || 0; }
  function addSpent(usd) { const p = currentPeriod(new Date()); lsSet("spent:" + p.key, String(spentThisPeriod() + usd)); }
  function resetLabel() { const e = currentPeriod(new Date()).end; return (e.getMonth() + 1) + "/" + e.getDate() + " 重置"; }
  function refreshBudget() {
    const spent = spentThisPeriod(), budget = Number(CFG.MONTHLY_BUDGET_USD) || 0;
    const over = budget > 0 && spent >= budget;
    state.budgetOver = over;
    $("budgetText").textContent = (over ? "本月預算已用完" : "本月已用 " + money(spent) + " / " + money(budget, 0)) + " · " + resetLabel();
    $("budgetFill").style.width = Math.min(100, budget ? (spent / budget) * 100 : 0) + "%";
    $("budget").classList.toggle("over", over);
    updateButtons();
  }

  // ---------- UI state ----------
  function updateButtons() {
    const sb = $("submitBtn");
    sb.disabled = state.streaming || state.budgetOver;
    sb.textContent = state.budgetOver ? "本月預算已用完" : "送出";
    $("stopBtn").hidden = !state.streaming;
    $("genState").hidden = !state.streaming;
    $("newBtn").disabled = state.streaming;
    const haveResult = !!state.currentMd && state.messages.length > 0 && state.messages[state.messages.length - 1].role === "assistant";
    $("extrasBar").hidden = !haveResult;
    Object.keys(EXTRAS).forEach((k) => {
      const b = $(EXTRAS[k].btn);
      const done = !!state.extras[k];
      b.disabled = state.streaming || state.budgetOver || done;
      b.textContent = EXTRAS[k].label + (done ? "（已完成）" : "");
    });
    $("convBadge").textContent = "目前對話：" + state.messages.filter((m) => m.role === "user").length + " 份紀錄";
  }
  function renderHistory() {
    const box = $("history");
    box.innerHTML = "";
    state.history.forEach((md, i) => {
      const d = document.createElement("details");
      const s = document.createElement("summary");
      s.textContent = "第 " + (i + 1) + " 份";
      const c = document.createElement("div");
      c.className = "md";
      renderInto(c, md);
      d.append(s, c);
      box.appendChild(d);
    });
  }

  // ---------- drawer ----------
  function pwStateText() {
    if (state.apiKey) return lsGet(LS.pw) ? "已解鎖（此瀏覽器已記住密碼）" : "已解鎖（本分頁有效）";
    if (lsGet(LS.pw)) return "此瀏覽器已記住密碼";
    return "尚未輸入";
  }
  function openDrawer() {
    $("setModel").value = model();
    $("setEffort").value = effort();
    $("pwState").textContent = pwStateText();
    $("drawer").classList.add("open");
    $("drawer").setAttribute("aria-hidden", "false");
    $("overlay").hidden = false;
  }
  function closeDrawer() {
    $("drawer").classList.remove("open");
    $("drawer").setAttribute("aria-hidden", "true");
    $("overlay").hidden = true;
  }
  function saveSettings() {
    lsSet(LS.model, $("setModel").value);
    lsSet(LS.effort, $("setEffort").value);
  }
  function forgetPassword() {
    lsDel(LS.pw); ssDel(SS.pw); state.apiKey = null;
    $("pwState").textContent = pwStateText();
    toast("已清除密碼，下次送出會重新詢問");
  }

  // ---------- 密碼與金鑰 ----------
  async function tryUnlock(pw) {
    const k = await KeyCrypto.decrypt(window.ENCRYPTED_KEY, pw);
    if (!/^sk-ant-/.test(k)) throw new Error("bad key");
    state.apiKey = k;
    return k;
  }
  function askPassword() {
    return new Promise((resolve) => {
      const dlg = $("pwDialog"), input = $("pwInput"), err = $("pwError"), remember = $("pwRemember");
      input.value = ""; err.hidden = true; remember.checked = !!lsGet(LS.pw);
      const form = $("pwForm");
      const cleanup = () => { form.removeEventListener("submit", onSubmit); $("pwCancel").removeEventListener("click", onCancel); dlg.removeEventListener("cancel", onCancel); };
      const onCancel = (e) => { if (e) e.preventDefault(); cleanup(); dlg.close(); resolve(null); };
      const onSubmit = async (e) => {
        e.preventDefault();
        const pw = input.value;
        if (!pw) return;
        $("pwOk").disabled = true; err.hidden = true;
        try {
          await tryUnlock(pw);
          if (remember.checked) { lsSet(LS.pw, pw); ssDel(SS.pw); } else { ssSet(SS.pw, pw); lsDel(LS.pw); }
          cleanup(); dlg.close(); resolve(state.apiKey);
        } catch (e2) {
          err.hidden = false; input.select();
        } finally { $("pwOk").disabled = false; }
      };
      form.addEventListener("submit", onSubmit);
      $("pwCancel").addEventListener("click", onCancel);
      dlg.addEventListener("cancel", onCancel);
      dlg.showModal();
      setTimeout(() => input.focus(), 0);
    });
  }
  /** 取得可用的 API key：記憶體 → 已存密碼 → 跳對話框 */
  async function getApiKey() {
    if (!window.ENCRYPTED_KEY) {
      toast("此站台尚未設定金鑰（docs/secret.js 為空），請管理者用 setup.html 產生。", "error");
      return null;
    }
    if (state.apiKey) return state.apiKey;
    const saved = lsGet(LS.pw) || ssGet(SS.pw);
    if (saved) {
      try { return await tryUnlock(saved); }
      catch (e) { lsDel(LS.pw); ssDel(SS.pw); toast("已記住的密碼無法解開目前的金鑰（可能已更換），請重新輸入", "error"); }
    }
    return askPassword();
  }

  // ---------- images ----------
  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1568;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        const dataUrl = c.toDataURL("image/jpeg", 0.85);
        resolve({ data: dataUrl.split(",")[1], media_type: "image/jpeg", url: dataUrl });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("無法讀取圖片：" + file.name)); };
      img.src = url;
    });
  }
  async function addImages(files) {
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      if (state.images.length >= CFG.MAX_IMAGES) { toast("最多只能附 " + CFG.MAX_IMAGES + " 張圖片", "error"); break; }
      try { state.images.push(await resizeImage(f)); } catch (e) { toast(e.message, "error"); }
    }
    renderThumbs();
  }
  function renderThumbs() {
    const box = $("thumbs");
    box.innerHTML = "";
    state.images.forEach((im, i) => {
      const t = document.createElement("div");
      t.className = "thumb";
      const img = document.createElement("img");
      img.src = im.url; img.alt = "圖片 " + (i + 1);
      const b = document.createElement("button");
      b.type = "button"; b.textContent = "✕"; b.setAttribute("aria-label", "移除圖片 " + (i + 1));
      b.addEventListener("click", () => { state.images.splice(i, 1); renderThumbs(); });
      t.append(img, b);
      box.appendChild(t);
    });
  }

  // ---------- Anthropic 直連（streaming）----------
  async function readSSE(resp, onEvent) {
    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let idx;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let ev = "message"; const data = [];
        block.split("\n").forEach((line) => {
          if (line.startsWith("event:")) ev = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        });
        if (!data.length) continue;
        let obj = null;
        try { obj = JSON.parse(data.join("\n")); } catch (e) { continue; }
        onEvent(ev, obj);
      }
    }
  }
  function priceFor(m) { return PRICING[m] || PRICING["claude-opus-4-8"]; }
  function costOf(u, m) {
    const p = priceFor(m);
    return ((u.input_tokens || 0) * p.input + (u.output_tokens || 0) * p.output +
      (u.cache_read_input_tokens || 0) * p.cacheRead + (u.cache_creation_input_tokens || 0) * p.input * 1.25) / 1e6;
  }
  function apiErrorMessage(status, j) {
    const e = (j && j.error) || {};
    const t = e.type || "", m = e.message || "";
    if (status === 401 || t === "authentication_error") return "金鑰無效或已被撤銷，請管理者重新用 setup.html 產生 secret.js。";
    if (status === 429 || t === "rate_limit_error") return "Anthropic 速率限制，請等幾十秒再試。";
    if (/credit balance|insufficient|billing/i.test(m)) return "Anthropic 額度已用完，等下次發放或到 Console 儲值。";
    if (status === 529 || t === "overloaded_error") return "Anthropic 伺服器忙碌中，請稍後再試。";
    if (status === 400) return "Anthropic 拒絕請求（400）：" + m;
    return "Anthropic API 錯誤（" + status + "）" + (m ? "：" + m : "");
  }
  /**
   * 呼叫 Claude：mode "review"（三段）或 "ap" / "ddx" / "summary"（按鈕式附加段落，effort 依 EXTRAS 設定）。
   * 回傳 {ok, text, usage, cost, stopReason, model}；錯誤以 throw 或 toast 處理。
   */
  async function callClaude({ mode, messages, onText, signal }) {
    const apiKey = await getApiKey();
    if (!apiKey) return { ok: false, text: "", cancelled: true };
    const system = [{ type: "text", text: PROMPTS.SYSTEM || "", cache_control: { type: "ephemeral" } }];
    if (mode !== "review") system.push({ type: "text", text: EXTRAS[mode].prompt() });
    const body = {
      model: model(),
      max_tokens: MAX_TOKENS,
      stream: true,
      system,
      messages,
      output_config: { effort: mode === "review" ? effort() : EXTRAS[mode].effort },
      fallbacks: "default",
    };
    const resp = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      const j = await resp.json().catch(() => null);
      const err = new Error(apiErrorMessage(resp.status, j));
      err.handled = true; err.status = resp.status;
      if (resp.status === 401) { state.apiKey = null; }
      throw err;
    }
    let text = "", usage = {}, usedModel = body.model, stopReason = null, apiErr = null;
    await readSSE(resp, (ev, d) => {
      if (ev === "message_start" && d.message) {
        usedModel = d.message.model || usedModel;
        usage = Object.assign({}, d.message.usage || {});
      } else if (ev === "content_block_delta" && d.delta && d.delta.type === "text_delta") {
        text += d.delta.text; onText(text);
      } else if (ev === "message_delta") {
        if (d.delta && d.delta.stop_reason) stopReason = d.delta.stop_reason;
        if (d.usage) usage = Object.assign({}, usage, d.usage);
      } else if (ev === "error") {
        apiErr = (d.error && d.error.message) || "stream error";
      }
    });
    if (apiErr) { const e = new Error("Anthropic 串流錯誤：" + apiErr); e.handled = true; throw e; }
    const cost = costOf(usage, usedModel);
    if (cost > 0) addSpent(cost);
    return { ok: !!stopReason, text, usage, cost, stopReason, model: usedModel };
  }

  // ---------- 共用的串流執行流程 ----------
  async function runStream({ mode, messages, el, usageEl, label }) {
    el.hidden = false; el.innerHTML = ""; el.classList.add("streaming");
    usageEl.textContent = "";
    state.streaming = true;
    state.abort = new AbortController();
    updateButtons();
    let full = "", result = null, timer = null, dirty = false;
    const flush = () => { dirty = false; renderInto(el, full); };
    const schedule = () => { if (!dirty) { dirty = true; timer = setTimeout(flush, 100); } };
    try {
      result = await callClaude({
        mode, messages, signal: state.abort.signal,
        onText: (t) => { full = t; if (mode === "review") state.currentMd = full; schedule(); },
      });
      if (result.cancelled) { /* 使用者取消輸入密碼 */ }
      else {
        usageEl.textContent = label + " " + money(result.cost, 4) + " · 本月累計 " + money(spentThisPeriod()) + " / " + money(CFG.MONTHLY_BUDGET_USD, 0) +
          (result.model !== model() ? " · 由 " + result.model + " 接手回答" : "");
        if (result.stopReason === "refusal") { toast("Claude 拒絕處理此內容（fallback 模型亦拒答）。請確認內容已去識別化。", "error"); result.ok = false; }
        else if (result.stopReason === "max_tokens") toast("輸出達到長度上限，結果可能不完整", "error");
        else if (!result.ok) toast("連線中斷，結果可能不完整", "error");
      }
    } catch (err) {
      if (err.name === "AbortError") toast("已停止");
      else toast(err.handled ? err.message : "無法連線到 Anthropic：" + err.message, "error");
    } finally {
      clearTimeout(timer);
      state.streaming = false;
      state.abort = null;
      el.classList.remove("streaming");
      if (full) renderInto(el, full); else el.hidden = (mode !== "review");
      refreshBudget();
    }
    return { ok: !!(result && result.ok && full), text: full, cancelled: !!(result && result.cancelled) };
  }

  // ---------- submit ----------
  async function submit() {
    if (state.streaming || state.budgetOver) return;
    const text = $("noteInput").value.trim();
    if (!text && !state.images.length) { toast("請先貼上病歷文字或附上圖片", "error"); return; }
    if (!window.ENCRYPTED_KEY) { toast("此站台尚未設定金鑰（docs/secret.js 為空），請管理者用 setup.html 產生。", "error"); return; }
    // 先確認金鑰可用，再動畫面
    const key = await getApiKey();
    if (!key) return;

    const content = state.images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.media_type, data: im.data } }));
    content.push({ type: "text", text: text || "（請依圖片內容處理）" });
    const userMsg = { role: "user", content };
    state.messages.push(userMsg);

    if (state.currentMd) { state.history.push(fullMd()); renderHistory(); }
    state.currentMd = ""; clearExtras();
    $("resultCard").hidden = false;

    const r = await runStream({ mode: "review", messages: state.messages, el: $("result"), usageEl: $("usageLine"), label: "本次" });
    state.currentMd = r.text;
    if (r.ok) {
      state.messages.push({ role: "assistant", content: r.text });
      $("noteInput").value = "";
      state.images = []; renderThumbs();
    } else {
      const i = state.messages.lastIndexOf(userMsg);
      if (i >= 0) state.messages.splice(i);
    }
    updateButtons();
  }

  // 附加段落（按鈕式）：各自另外呼叫一次，結果不加進對話，避免後續請求變長
  const EXTRAS = {
    ap: { btn: "apBtn", el: "ap", usage: "apUsage", label: "Assessment & plan", effort: "high", prompt: () => PROMPTS.AP || "",
      ask: "請依上面這份病歷輸出 Assessment & plan（Assessment & plan 模式）。" },
    ddx: { btn: "ddxBtn", el: "ddx", usage: "ddxUsage", label: "鑑別診斷", effort: "high", prompt: () => PROMPTS.DDX || "",
      ask: "請依上面這份病歷列出 differential diagnosis（鑑別診斷模式）。" },
    summary: { btn: "summaryBtn", el: "summary", usage: "summaryUsage", label: "Summary", effort: "medium", prompt: () => PROMPTS.SUMMARY || "",
      ask: "請依上面這份病歷輸出病史摘要（Summary 模式）。" },
  };
  const EXTRA_ORDER = ["ap", "ddx", "summary"];

  function fullMd() {
    return [state.currentMd].concat(EXTRA_ORDER.map((k) => state.extras[k]).filter(Boolean)).join("\n\n");
  }
  function clearExtras() {
    EXTRA_ORDER.forEach((k) => {
      state.extras[k] = "";
      $(EXTRAS[k].el).hidden = true; $(EXTRAS[k].el).innerHTML = ""; $(EXTRAS[k].usage).textContent = "";
    });
  }
  async function runExtra(kind) {
    const cfg = EXTRAS[kind];
    if (!cfg || state.streaming || state.budgetOver || !state.currentMd || state.extras[kind]) return;
    const messages = state.messages.concat([{ role: "user", content: cfg.ask }]);
    const r = await runStream({ mode: kind, messages, el: $(cfg.el), usageEl: $(cfg.usage), label: cfg.label });
    if (r.ok) state.extras[kind] = r.text;
    updateButtons();
  }

  function newConversation() {
    if (state.streaming) return;
    state.messages = []; state.history = []; state.currentMd = ""; clearExtras();
    $("result").innerHTML = ""; $("history").innerHTML = ""; $("usageLine").textContent = "";
    $("resultCard").hidden = true;
    $("noteInput").value = ""; state.images = []; renderThumbs();
    updateButtons();
  }

  function downloadMd() {
    if (!state.currentMd) { toast("目前沒有結果可下載", "error"); return; }
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    const name = "病歷修訂_" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "_" + p(d.getHours()) + p(d.getMinutes()) + ".md";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([fullMd()], { type: "text/markdown;charset=utf-8" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- wiring ----------
  function init() {
    if (!hasMd) toast("Markdown 函式庫載入失敗，將以純文字顯示結果", "error");
    if (!window.KeyCrypto || !window.crypto || !window.crypto.subtle) toast("此瀏覽器不支援 WebCrypto，無法解鎖金鑰（請用新版 Chrome/Edge/Safari，且需 https 或 localhost）", "error");
    if (!PROMPTS.SYSTEM || !PROMPTS.AP || !PROMPTS.DDX || !PROMPTS.SUMMARY) toast("prompts.js 載入失敗或版本過舊，請重新整理", "error");
    $("settingsBtn").addEventListener("click", openDrawer);
    $("closeSettings").addEventListener("click", closeDrawer);
    $("overlay").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("pwDialog").open) closeDrawer();
      if (e.ctrlKey && e.key === "Enter" && !$("pwDialog").open) { e.preventDefault(); submit(); }
    });
    $("saveBtn").addEventListener("click", () => { saveSettings(); toast("設定已儲存"); closeDrawer(); });
    $("forgetPwBtn").addEventListener("click", forgetPassword);
    $("submitBtn").addEventListener("click", submit);
    $("newBtn").addEventListener("click", newConversation);
    $("stopBtn").addEventListener("click", () => state.abort && state.abort.abort());
    EXTRA_ORDER.forEach((k) => $(EXTRAS[k].btn).addEventListener("click", () => runExtra(k)));
    $("copyMdBtn").addEventListener("click", async () => {
      if (!state.currentMd) return toast("目前沒有結果可複製", "error");
      toast((await copyText(fullMd())) ? "已複製 Markdown" : "複製失敗", "");
    });
    $("dlBtn").addEventListener("click", downloadMd);

    // image zone
    const zone = $("imgZone"), fin = $("imgInput");
    zone.addEventListener("click", () => fin.click());
    zone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fin.click(); } });
    fin.addEventListener("change", () => { addImages(fin.files); fin.value = ""; });
    ["dragover", "dragenter"].forEach((n) => zone.addEventListener(n, (e) => { e.preventDefault(); zone.classList.add("drag"); }));
    ["dragleave", "drop"].forEach((n) => zone.addEventListener(n, () => zone.classList.remove("drag")));
    zone.addEventListener("drop", (e) => { e.preventDefault(); addImages(e.dataTransfer.files); });

    // textarea drop of text files
    const ta = $("noteInput");
    ta.addEventListener("dragover", (e) => { e.preventDefault(); ta.classList.add("drag"); });
    ta.addEventListener("dragleave", () => ta.classList.remove("drag"));
    ta.addEventListener("drop", async (e) => {
      e.preventDefault(); ta.classList.remove("drag");
      const files = Array.from(e.dataTransfer.files);
      const imgs = files.filter((f) => f.type.startsWith("image/"));
      if (imgs.length) addImages(imgs);
      const f = files.find((x) => /\.(txt|md)$/i.test(x.name));
      if (f) ta.value = await f.text();
      else if (!imgs.length && files.length) toast("僅支援 .txt / .md 檔", "error");
    });

    refreshBudget();
    if (!window.ENCRYPTED_KEY) toast("此站台尚未設定金鑰，管理者請用 setup.html 產生 secret.js", "error");
  }
  init();
})();
