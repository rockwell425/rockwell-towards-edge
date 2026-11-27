(() => {
  "use strict";

  const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
  const MAX_JSON_BYTES = 64 * 1024 * 1024;
  const CHATGPT_HOSTS = new Set(["chatgpt.com", "chat.openai.com"]);
  const IMAGE_HOST_SUFFIXES = [
    "oaiusercontent.com", "openai.com", "chatgpt.com",
    "claudeusercontent.com", "anthropic.com", "claude.ai",
    "googleusercontent.com", "ggpht.com", "google.com",
    "bigmodel.cn", "chatglm.cn", "deepseek.com"
  ];

  function allowedImageUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:") return false;
      const host = url.hostname.toLowerCase();
      return IMAGE_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
    } catch {
      return false;
    }
  }

  function allowedSender(sender = {}) {
    if (sender.id && sender.id === chrome.runtime.id && !sender.tab) return true;
    const raw = sender.tab?.url || sender.url || "";
    try {
      const url = new URL(raw);
      if (url.protocol === "chrome-extension:" && url.hostname === chrome.runtime.id) return true;
      if (url.protocol !== "https:") return false;
      const host = url.hostname.toLowerCase();
      return CHATGPT_HOSTS.has(host) || ["claude.ai", "gemini.google.com", "chat.deepseek.com", "deepseek.com", "www.deepseek.com", "chatglm.cn", "www.chatglm.cn"].includes(host);
    } catch {
      return false;
    }
  }

  function safeHeaders(headers = {}, allowAuthorization = false) {
    const result = {};
    if (allowAuthorization && typeof headers.Authorization === "string" && /^Bearer\s+[A-Za-z0-9._~+\/=-]+$/i.test(headers.Authorization.trim())) result.Authorization = headers.Authorization.trim();
    return result;
  }


  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  function sniffImageMime(buffer, declared = "") {
    const bytes = new Uint8Array(buffer);
    const text4 = String.fromCharCode(...bytes.slice(0, 4));
    if (bytes[0] === 0x89 && text4.slice(1) === "PNG") return "image/png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (text4 === "GIF8") return "image/gif";
    if (text4 === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
    if (text4 === "BM") return "image/bmp";
    if (String.fromCharCode(...bytes.slice(4, 12)).includes("ftypavif")) return "image/avif";
    return /^image\//i.test(declared) ? declared.split(";")[0] : "";
  }

  async function responseToImage(response, target, maxBytes) {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (!allowedImageUrl(response.url || target)) throw new Error("图片重定向到了不允许的地址");
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength && contentLength > maxBytes) throw new Error("图片超过大小限制");
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) throw new Error("图片超过大小限制");
    const declared = response.headers.get("content-type") || "";
    const mime = sniffImageMime(buffer, declared);
    if (!mime) throw new Error(`返回内容不是可识别图片：${declared || "unknown"}`);
    return {
      ok: true,
      dataUrl: `data:${mime};base64,${arrayBufferToBase64(buffer)}`,
      mime,
      size: buffer.byteLength,
      finalUrl: response.url || target
    };
  }

  async function fetchImage(url, maxBytes = MAX_IMAGE_BYTES, headers = {}) {
    const target = String(url || "").trim();
    if (!allowedImageUrl(target)) throw new Error("不允许下载该图片地址");
    let lastError = null;
    for (const credentials of ["include", "omit"]) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
          const response = await fetch(target, {
            credentials,
            cache: "no-store",
            redirect: "follow",
            signal: controller.signal,
            headers: {
              Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
              ...safeHeaders(headers, allowedJsonUrl(target))
            }
          });
          return await responseToImage(response, target, maxBytes);
        } finally {
          clearTimeout(timer);
        }
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error("图片下载失败");
  }

  function allowedJsonUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && CHATGPT_HOSTS.has(url.hostname);
    } catch {
      return false;
    }
  }

  async function fetchJson(url, headers = {}, timeoutMs = 25000) {
    if (!allowedJsonUrl(url)) throw new Error("不允许读取该 JSON 地址");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(3000, Math.min(Number(timeoutMs) || 25000, 60000)));
    try {
      const response = await fetch(url, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        redirect: "follow",
        headers: { Accept: "application/json", ...safeHeaders(headers, true) },
        signal: controller.signal
      });
      if (!allowedJsonUrl(response.url || url)) throw new Error("JSON 请求重定向到了不允许的地址");
      const length = Number(response.headers.get("content-length") || 0);
      if (length && length > MAX_JSON_BYTES) throw new Error("JSON 响应超过大小限制");
      const text = await response.text();
      if (text.length > MAX_JSON_BYTES) throw new Error("JSON 响应超过大小限制");
      let data;
      try { data = JSON.parse(text); } catch { throw new Error("返回内容不是 JSON"); }
      if (!response.ok) throw new Error(`HTTP ${response.status}${data?.detail ? ` · ${data.detail}` : ""}`);
      return { ok: true, data };
    } finally {
      clearTimeout(timer);
    }
  }

  function safeChatGptOrigin(sourceUrl) {
    try {
      const url = new URL(sourceUrl || "https://chatgpt.com/");
      if (url.protocol === "https:" && CHATGPT_HOSTS.has(url.hostname)) return url.origin;
    } catch {}
    return "https://chatgpt.com";
  }

  async function chatGptAccessToken(origin) {
    const candidates = [`${origin}/api/auth/session`, "https://chatgpt.com/api/auth/session"];
    for (const url of [...new Set(candidates)]) {
      try {
        const response = await fetch(url, { credentials: "include", cache: "no-store", headers: { Accept: "application/json" } });
        if (!response.ok) continue;
        const data = await response.json();
        const token = data?.accessToken || data?.access_token || "";
        if (token) return token;
      } catch {}
    }
    return "";
  }

  function assetIds(...values) {
    const result = [];
    const add = (value) => {
      let raw = String(value || "").trim();
      if (!raw) return;
      if (/^https?:/i.test(raw)) {
        try {
          const url = new URL(raw);
          const match = url.pathname.match(/\/(?:files?|assets?)\/([^/?#]+)(?:\/download)?/i);
          if (match?.[1]) raw = decodeURIComponent(match[1]); else return;
        } catch { return; }
      } else {
        raw = raw.replace(/^(?:file-service|sediment|asset):\/\//i, "").replace(/^\/+/, "").split(/[?#]/)[0];
      }
      for (const candidate of [raw, raw.split("/").filter(Boolean).at(-1)]) {
        if (candidate && !result.includes(candidate)) result.push(candidate);
      }
    };
    values.forEach(add);
    return result;
  }

  function collectHttpUrls(value, result = [], depth = 0) {
    if (depth > 7 || value == null) return result;
    if (typeof value === "string") {
      const direct = value.match(/https?:\/\/[^\s"'<>\\]+/g) || [];
      direct.forEach((url) => { if (!result.includes(url)) result.push(url.replace(/\\u0026/g, "&")); });
      return result;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => collectHttpUrls(item, result, depth + 1));
      return result;
    }
    if (typeof value === "object") {
      const priority = ["download_url", "downloadUrl", "signed_url", "signedUrl", "image_url", "imageUrl", "content_url", "contentUrl", "file_url", "fileUrl", "asset_url", "assetUrl", "url", "src"];
      priority.forEach((key) => collectHttpUrls(value[key], result, depth + 1));
      Object.entries(value).forEach(([key, child]) => { if (!priority.includes(key)) collectHttpUrls(child, result, depth + 1); });
    }
    return result;
  }

  async function endpointImageOrUrls(url, headers, maxBytes) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(url, {
        credentials: "include",
        cache: "no-store",
        redirect: "follow",
        signal: controller.signal,
        headers: { Accept: "image/*,application/json,*/*", ...safeHeaders(headers, true) }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!allowedImageUrl(response.url || url) && !allowedJsonUrl(response.url || url)) throw new Error("资源请求重定向到了不允许的地址");
      const type = response.headers.get("content-type") || "";
      if (/^image\//i.test(type) || /octet-stream/i.test(type)) return await responseToImage(response, url, maxBytes);
      const text = await response.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = text; }
      const urls = collectHttpUrls(data);
      for (const candidate of urls) {
        try { return await fetchImage(candidate, maxBytes); } catch {}
      }
      throw new Error(`资源接口未返回可下载图片：${type || "unknown"}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async function resolveChatGptAsset(message) {
    const maxBytes = Math.max(1024, Math.min(Number(message.maxBytes) || MAX_IMAGE_BYTES, MAX_IMAGE_BYTES));
    const directUrl = String(message.url || "").trim();
    if (/^https?:\/\//i.test(directUrl)) {
      try { return await fetchImage(directUrl, maxBytes); } catch {}
    }
    const origin = safeChatGptOrigin(message.sourceUrl);
    const token = await chatGptAccessToken(origin);
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const ids = assetIds(message.fileId, message.assetPointer, directUrl);
    if (!ids.length) throw new Error("ChatGPT 图片没有可解析的资源 ID");
    let lastError = null;
    for (const id of ids) {
      const encoded = encodeURIComponent(id);
      const endpoints = [
        `${origin}/backend-api/files/${encoded}/download`,
        `${origin}/backend-api/files/${encoded}/download?download=1`,
        `${origin}/backend-api/files/${encoded}`,
        `${origin}/backend-api/assets/${encoded}/download`,
        `${origin}/backend-api/assets/${encoded}`
      ];
      for (const endpoint of endpoints) {
        try {
          return await endpointImageOrUrls(endpoint, authHeaders, maxBytes);
        } catch (error) {
          lastError = error;
        }
      }
    }
    throw lastError || new Error("ChatGPT 图片资源解析失败");
  }

  const MEDIA_DB_NAME = "RockwellTowardsMedia060";
  const MEDIA_STORE_NAME = "media";

  function openMediaDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(MEDIA_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
          const store = db.createObjectStore(MEDIA_STORE_NAME, { keyPath: "id" });
          store.createIndex("captureId", "captureId", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("媒体库打开失败"));
    });
  }

  function dataUrlToBlob(dataUrl) {
    const match = String(dataUrl || "").match(/^data:([^;,]+);base64,(.+)$/s);
    if (!match) throw new Error("媒体数据格式无效");
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: match[1] || "application/octet-stream" });
  }

  async function storeMedia(message) {
    const dataUrl = String(message.dataUrl || "");
    if (!dataUrl.startsWith("data:image/")) throw new Error("只允许保存图片媒体");
    const captureId = String(message.captureId || "").slice(0, 180);
    const mediaId = String(message.mediaId || `${captureId}:${message.messageId || "message"}:${message.blockIndex || 0}`).slice(0, 512);
    if (!captureId || !mediaId) throw new Error("媒体标识缺失");
    const blob = dataUrlToBlob(dataUrl);
    if (blob.size > MAX_IMAGE_BYTES) throw new Error("图片超过媒体库大小限制");
    const db = await openMediaDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(MEDIA_STORE_NAME, "readwrite");
        tx.objectStore(MEDIA_STORE_NAME).put({ id: mediaId, captureId, blob, mime: blob.type, size: blob.size, updatedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("媒体保存失败"));
        tx.onabort = () => reject(tx.error || new Error("媒体保存被中止"));
      });
    } finally { db.close(); }
    return { ok: true, mediaId, mime: blob.type, size: blob.size };
  }

  async function getMedia(message) {
    const mediaId = String(message.mediaId || "");
    if (!mediaId) throw new Error("媒体标识缺失");
    const db = await openMediaDb();
    try {
      const record = await new Promise((resolve, reject) => {
        const request = db.transaction(MEDIA_STORE_NAME, "readonly").objectStore(MEDIA_STORE_NAME).get(mediaId);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("媒体读取失败"));
      });
      if (!record?.blob) throw new Error("媒体已不存在");
      const buffer = await record.blob.arrayBuffer();
      return { ok: true, mediaId, dataUrl: `data:${record.mime || record.blob.type || "application/octet-stream"};base64,${arrayBufferToBase64(buffer)}`, mime: record.mime || record.blob.type || "", size: record.size || record.blob.size || buffer.byteLength };
    } finally { db.close(); }
  }

  async function deleteCaptureMedia(captureId) {
    const id = String(captureId || "");
    if (!id) return { ok: true, deleted: 0 };
    const db = await openMediaDb();
    let deleted = 0;
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(MEDIA_STORE_NAME, "readwrite");
        const index = tx.objectStore(MEDIA_STORE_NAME).index("captureId");
        const request = index.openCursor(IDBKeyRange.only(id));
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          cursor.delete(); deleted += 1; cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("媒体删除失败"));
      });
    } finally { db.close(); }
    return { ok: true, deleted };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!allowedSender(sender)) {
      if (/^ROCKWELL_/.test(String(message?.type || ""))) { sendResponse({ ok: false, error: "不允许的消息来源" }); return false; }
      return false;
    }
    if (message?.type === "ROCKWELL_STORE_MEDIA") {
      storeMedia(message).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "ROCKWELL_GET_MEDIA") {
      getMedia(message).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "ROCKWELL_DELETE_CAPTURE_MEDIA") {
      deleteCaptureMedia(message.captureId).then(sendResponse).catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "ROCKWELL_FETCH_IMAGE") {
      fetchImage(message.url, Math.max(1024, Math.min(Number(message.maxBytes) || MAX_IMAGE_BYTES, MAX_IMAGE_BYTES)), message.headers || {})
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "ROCKWELL_RESOLVE_CHATGPT_ASSET") {
      resolveChatGptAsset(message)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    if (message?.type === "ROCKWELL_FETCH_JSON") {
      fetchJson(message.url, message.headers || {}, message.timeoutMs)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
      return true;
    }
    return false;
  });
})();
