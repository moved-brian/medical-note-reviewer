// 以共用密碼加密／解密 Anthropic API key（WebCrypto：PBKDF2-SHA256 + AES-256-GCM）。
// 由 app.js 與 setup.html 共用。所有運算都在瀏覽器本機完成，不會把密碼或金鑰傳到任何地方。
"use strict";
window.KeyCrypto = (function () {
  const ITERATIONS = 600000; // PBKDF2 次數；越大越難離線暴力破解，一般電腦約 0.5–1 秒
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function b64(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))); }
  function unb64(s) { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }

  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  /** 回傳可直接寫進 docs/secret.js 的物件 */
  async function encrypt(apiKey, password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, ITERATIONS);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(apiKey.trim()));
    return { v: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
  }

  /** 密碼錯誤時 AES-GCM 驗證會失敗並丟出例外；呼叫端據此判斷「密碼錯誤」 */
  async function decrypt(blob, password) {
    if (!blob || blob.v !== 1) throw new Error("secret.js 格式不正確");
    const key = await deriveKey(password, unb64(blob.salt), blob.iterations || ITERATIONS);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(blob.iv) }, key, unb64(blob.ct));
    return dec.decode(pt);
  }

  return { encrypt, decrypt, ITERATIONS };
})();
