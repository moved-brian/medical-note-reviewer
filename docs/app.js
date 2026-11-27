"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const LS = { url: "worker_url", token: "access_token", model: "model", effort: "effort" };
  const MAX_IMAGES = 4;
  const hasMd = typeof window.marked !== "undefined" && typeof window.DOMPurify !== "undefined";

  // ---------- state ----------
  const state = {
    messages: [],      // Anthropic-style messages
    images: [],        // {data, media_type, url}
    history: [],       // prior assistant markdown, shown collapsed
    currentMd: "",
    ddxMd: "",         // differential diagnosis markdown for the current record
    streaming: false,
    budgetOver: false,
    abort: null,
    lastCost: null,
  };

  // ---------- helpers ----------
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function workerUrl() {
    const v = lsGet(LS.url) || (window.APP_CONFIG && window.APP_CONFIG.WORKER_URL) || "";
    return v.trim().replace(/\/+$/, "");
  }
  function token() { return lsGet(LS.token) || ""; }
  function toast(msg, type) {
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.textContent = msg;
    $("toasts").appendChild(el);
    setTimeout(() => el.remove(), type === "error" ? 6000 : 3500);
  }
  function money(n, d) { return "$" + Number(n).toFixed(d == null ? 2 : d); }
  function needConfig() {
    if (!workerUrl()) { toast("請先在設定中填入 WORKER_URL", "error"); openDrawer(); return true; }
    return false;
  }
  function headers(json) {
    const h = { Authorization: "Bearer " + token() };
    if (json) h["Content-Type"] = "application/json";
    return h;
  }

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

  // ---------- budget ----------
  function resetLabel(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return (d.getMonth() + 1) + "/" + d.getDate() + " 重置";
  }
  function setBudget(spent, budget, disabled, periodEnd) {
    const over = !!disabled || (budget > 0 && spent >= budget);
    state.budgetOver = over;
    if (periodEnd) state.periodEnd = periodEnd;
    const rl = resetLabel(state.periodEnd);
    $("budgetText").textContent = (over ? "本月預算已用完" : "本月已用 " + money(spent) + " / " + money(budget, 0)) + (rl ? " · " + rl : "");
    $("budgetFill").style.width = Math.min(100, budget ? (spent / budget) * 100 : 0) + "%";
    $("budget").classList.toggle("over", over);
    updateButtons();
  }
  async function refreshStatus(quiet) {
    if (!workerUrl()) return null;
    try {
      const r = await fetch(workerUrl() + "/api/status", { headers: headers(false) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error((j && j.error && j.error.message) || "HTTP " + r.status);
      setBudget(j.spent_usd, j.budget_usd, j.disabled, j.period_end);
      return j;
    } catch (e) {
      if (!quiet) throw e;
      return null;
    }
  }

  // ---------- UI state ----------
  function updateButtons() {
    const sb = $("submitBtn");
    sb.disabled = state.streaming || state.budgetOver;
    sb.textContent = state.budgetOver ? "本月預算已用完" : "送出";
    $("stopBtn").hidden = !state.streaming;
    $("genState").hidden = !state.streaming;
    $("newBtn").disabled = state.streaming;
    const canDdx = !state.streaming && !state.budgetOver && !!state.currentMd && !state.ddxMd &&
      state.messages.length > 0 && state.messages[state.messages.length - 1].role === "assistant";
    $("ddxBar").hidden = !canDdx;
    $("ddxBtn").disabled = state.streaming;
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
  function openDrawer() {
    $("setUrl").value = lsGet(LS.url) || (window.APP_CONFIG && window.APP_CONFIG.WORKER_URL) || "";
    $("setToken").value = token();
    $("setModel").value = lsGet(LS.model) || "claude-opus-5-5";
    $("setEffort").value = lsGet(LS.effort) || "medium";
    $("drawer").classList.add("open");
    $("drawer").setAttribute("aria-hidden", "false");
    $("overlay").hidden = false;
    $("setUrl").focus();
  }
  function closeDrawer() {
    $("drawer").classList.remove("open");
    $("drawer").setAttribute("aria-hidden", "true");
    $("overlay").hidden = true;
  }
  function saveSettings() {
    lsSet(LS.url, $("setUrl").value.trim());
    lsSet(LS.token, $("setToken").value);
    lsSet(LS.model, $("setModel").value);
    lsSet(LS.effort, $("setEffort").value);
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
      if (state.images.length >= MAX_IMAGES) { toast("最多只能附 " + MAX_IMAGES + " 張圖片", "error"); break; }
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

  // ---------- SSE ----------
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

  // ---------- submit ----------
  async function submit() {
    if (state.streaming || state.budgetOver) return;
    if (needConfig()) return;
    const text = $("noteInput").value.trim();
    if (!text && !state.images.length) { toast("請先貼上病歷文字或附上圖片", "error"); return; }

    const content = state.images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.media_type, data: im.data } }));
    content.push({ type: "text", text: text || "（請依圖片內容處理）" });
    const userMsg = { role: "user", content };
    state.messages.push(userMsg);

    if (state.currentMd) { state.history.push(fullMd()); renderHistory(); }
    state.currentMd = ""; state.ddxMd = "";
    $("ddx").hidden = true; $("ddx").innerHTML = ""; $("ddxUsage").textContent = "";
    $("resultCard").hidden = false;
    $("usageLine").textContent = "";
    const resEl = $("result");
    resEl.innerHTML = "";
    resEl.classList.add("streaming");

    state.streaming = true;
    state.abort = new AbortController();
    updateButtons();

    let full = "", ok = false, gotError = false, timer = null, dirty = false;
    const flush = () => { dirty = false; renderInto(resEl, full); };
    const schedule = () => { if (!dirty) { dirty = true; timer = setTimeout(flush, 100); } };

    try {
      const body = { messages: state.messages };
      const m = lsGet(LS.model), e = lsGet(LS.effort);
      if (m) body.model = m;
      if (e) body.effort = e;
      const resp = await fetch(workerUrl() + "/api/review", {
        method: "POST", headers: headers(true), body: JSON.stringify(body), signal: state.abort.signal,
      });
      if (!resp.ok) {
        const j = await resp.json().catch(() => null);
        const err = (j && j.error) || {};
        gotError = true;
        toast(err.message || "請求失敗（HTTP " + resp.status + "）", "error");
        if (err.code === "budget_exceeded" || resp.status === 402) { setBudget(1, 1, true); }
        throw new Error("handled");
      }
      await readSSE(resp, (ev, d) => {
        if (ev === "delta") { full += d.text || ""; state.currentMd = full; schedule(); }
        else if (ev === "usage") {
          $("usageLine").textContent = "本次 " + money(d.cost_usd, 4) + " · 本月累計 " + money(d.spent_usd) + " / " + money(d.budget_usd, 0);
          setBudget(d.spent_usd, d.budget_usd, d.spent_usd >= d.budget_usd, d.period_end);
        } else if (ev === "done") { ok = true; }
        else if (ev === "error") {
          gotError = true;
          toast(d.message || d.code || "發生錯誤", "error");
          if (d.code === "budget_exceeded") setBudget(1, 1, true);
        }
      });
      if (!ok && !gotError) toast("連線中斷，結果可能不完整", "error");
    } catch (err) {
      if (err.name === "AbortError") toast("已停止");
      else if (err.message !== "handled") toast("無法連線到 Worker：" + err.message, "error");
    } finally {
      clearTimeout(timer);
      state.streaming = false;
      state.abort = null;
      resEl.classList.remove("streaming");
      state.currentMd = full;
      if (full) renderInto(resEl, full);
      if (ok && full) {
        state.messages.push({ role: "assistant", content: full });
        $("noteInput").value = "";
        state.images = []; renderThumbs();
      } else {
        // failed / aborted: drop the user message so the conversation stays valid
        const i = state.messages.lastIndexOf(userMsg);
        if (i >= 0) state.messages.splice(i);
      }
      updateButtons();
      refreshStatus(true);
    }
  }

  function fullMd() {
    return state.currentMd + (state.ddxMd ? "\n\n" + state.ddxMd : "");
  }

  const DDX_USER_TEXT = "請依上面這份病歷列出 differential diagnosis（鑑別診斷模式）。";

  // 鑑別診斷：另外呼叫一次 Worker（mode: "ddx"），不把結果加進對話，避免後續請求變長
  async function runDdx() {
    if (state.streaming || state.budgetOver || !state.currentMd || state.ddxMd) return;
    if (needConfig()) return;
    const el = $("ddx");
    el.hidden = false; el.innerHTML = ""; el.classList.add("streaming");
    $("ddxUsage").textContent = "";
    state.streaming = true;
    state.abort = new AbortController();
    updateButtons();

    let full = "", ok = false, gotError = false, timer = null, dirty = false;
    const flush = () => { dirty = false; renderInto(el, full); };
    const schedule = () => { if (!dirty) { dirty = true; timer = setTimeout(flush, 100); } };

    try {
      const body = { mode: "ddx", messages: state.messages.concat([{ role: "user", content: DDX_USER_TEXT }]) };
      const m = lsGet(LS.model);
      if (m) body.model = m;
      const resp = await fetch(workerUrl() + "/api/review", {
        method: "POST", headers: headers(true), body: JSON.stringify(body), signal: state.abort.signal,
      });
      if (!resp.ok) {
        const j = await resp.json().catch(() => null);
        const err = (j && j.error) || {};
        gotError = true;
        toast(err.message || "請求失敗（HTTP " + resp.status + "）", "error");
        if (err.code === "budget_exceeded" || resp.status === 402) { setBudget(1, 1, true); }
        throw new Error("handled");
      }
      await readSSE(resp, (ev, d) => {
        if (ev === "delta") { full += d.text || ""; schedule(); }
        else if (ev === "usage") {
          $("ddxUsage").textContent = "鑑別診斷 " + money(d.cost_usd, 4) + " · 本月累計 " + money(d.spent_usd) + " / " + money(d.budget_usd, 0);
          setBudget(d.spent_usd, d.budget_usd, d.spent_usd >= d.budget_usd, d.period_end);
        } else if (ev === "done") { ok = true; }
        else if (ev === "error") {
          gotError = true;
          toast(d.message || d.code || "發生錯誤", "error");
          if (d.code === "budget_exceeded") setBudget(1, 1, true);
        }
      });
      if (!ok && !gotError) toast("連線中斷，鑑別診斷可能不完整", "error");
    } catch (err) {
      if (err.name === "AbortError") toast("已停止");
      else if (err.message !== "handled") toast("無法連線到 Worker：" + err.message, "error");
    } finally {
      clearTimeout(timer);
      state.streaming = false;
      state.abort = null;
      el.classList.remove("streaming");
      if (full) renderInto(el, full); else el.hidden = true;
      if (ok && full) state.ddxMd = full;
      updateButtons();
      refreshStatus(true);
    }
  }

  function newConversation() {
    if (state.streaming) return;
    state.messages = []; state.history = []; state.currentMd = ""; state.ddxMd = "";
    $("result").innerHTML = ""; $("history").innerHTML = ""; $("usageLine").textContent = "";
    $("ddx").hidden = true; $("ddx").innerHTML = ""; $("ddxUsage").textContent = "";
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
    $("settingsBtn").addEventListener("click", openDrawer);
    $("closeSettings").addEventListener("click", closeDrawer);
    $("overlay").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeDrawer();
      if (e.ctrlKey && e.key === "Enter") { e.preventDefault(); submit(); }
    });
    $("toggleToken").addEventListener("click", () => {
      const i = $("setToken"), show = i.type === "password";
      i.type = show ? "text" : "password";
      $("toggleToken").textContent = show ? "隱藏" : "顯示";
    });
    $("saveBtn").addEventListener("click", () => {
      saveSettings(); toast("設定已儲存"); closeDrawer(); refreshStatus(true);
    });
    $("testBtn").addEventListener("click", async () => {
      saveSettings();
      if (needConfig()) return;
      try {
        const j = await refreshStatus(false);
        toast("連線成功：本月已用 " + money(j.spent_usd) + " / " + money(j.budget_usd, 0) + (resetLabel(j.period_end) ? "，" + resetLabel(j.period_end) : ""));
      } catch (e) { toast("連線失敗：" + e.message, "error"); }
    });
    $("submitBtn").addEventListener("click", submit);
    $("newBtn").addEventListener("click", newConversation);
    $("stopBtn").addEventListener("click", () => state.abort && state.abort.abort());
    $("ddxBtn").addEventListener("click", runDdx);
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

    updateButtons();
    refreshStatus(true);
  }
  init();
})();
