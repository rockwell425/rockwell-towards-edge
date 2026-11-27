(() => {
  "use strict";

  const HISTORY_RECORD_PREFIX = "rockwellCaptureHistory:";
  const LAST_REF_KEY = "rockwellLastCaptureRef060";
  const PREVIEW_REF_KEY = "rockwellPreviewCaptureRef060";
  const PRINT_REF_KEY = "rockwellPrintCaptureRef060";
  const LEGACY_KEYS = ["rockwellLastCapture", "rockwellPreviewPayload", "rockwellPrintPayload"];

  const recordKeyFor = (captureId) => captureId ? `${HISTORY_RECORD_PREFIX}${captureId}` : "";

  async function loadRecord(ref) {
    const recordKey = typeof ref === "string" ? ref : ref?.recordKey || recordKeyFor(ref?.captureId);
    if (!recordKey) return null;
    const stored = await chrome.storage.local.get(recordKey);
    const capture = stored[recordKey];
    return capture?.messages ? capture : null;
  }

  async function ensureRecord(capture) {
    if (!capture?.captureId || !Array.isArray(capture.messages)) return null;
    const recordKey = recordKeyFor(capture.captureId);
    const existing = await chrome.storage.local.get(recordKey);
    if (!existing[recordKey]?.messages) await chrome.storage.local.set({ [recordKey]: capture });
    return { captureId: capture.captureId, recordKey, sourceUrl: capture.sourceUrl || "", updatedAt: new Date().toISOString() };
  }

  async function hydrateMedia(capture) {
    if (!capture?.messages) return capture;
    const jobs = [];
    const messages = capture.messages.map((message) => ({
      ...message,
      blocks: (message.blocks || []).map((block) => {
        if (block.type !== "image" || block.dataUrl || !block.mediaId) return block;
        const clone = { ...block };
        jobs.push(clone);
        return clone;
      })
    }));
    let cursor = 0;
    const cache = new Map();
    const worker = async () => {
      while (cursor < jobs.length) {
        const block = jobs[cursor++];
        try {
          let result = cache.get(block.mediaId);
          if (!result) {
            result = chrome.runtime.sendMessage({ type: "ROCKWELL_GET_MEDIA", mediaId: block.mediaId });
            cache.set(block.mediaId, result);
          }
          result = await result;
          if (result?.ok && result.dataUrl) {
            block.dataUrl = result.dataUrl;
            block.fetchStatus = "blob-loaded";
          }
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
    return { ...capture, messages };
  }

  async function getLastCapture() {
    const stored = await chrome.storage.local.get([LAST_REF_KEY, "rockwellLastCapture"]);
    const byRef = await loadRecord(stored[LAST_REF_KEY]);
    return byRef || (stored.rockwellLastCapture?.messages ? stored.rockwellLastCapture : null);
  }

  async function getPreviewCapture() {
    const stored = await chrome.storage.local.get([PREVIEW_REF_KEY, LAST_REF_KEY, "rockwellPreviewPayload", "rockwellLastCapture"]);
    const byRef = await loadRecord(stored[PREVIEW_REF_KEY] || stored[LAST_REF_KEY]);
    return byRef || (stored.rockwellPreviewPayload?.messages ? stored.rockwellPreviewPayload : null) || (stored.rockwellLastCapture?.messages ? stored.rockwellLastCapture : null);
  }

  async function setLastCapture(capture) {
    const ref = await ensureRecord(capture);
    if (!ref) return null;
    await chrome.storage.local.set({ [LAST_REF_KEY]: ref });
    await chrome.storage.local.remove("rockwellLastCapture");
    return ref;
  }

  async function setPreviewCapture(capture) {
    const ref = await ensureRecord(capture);
    if (!ref) return null;
    await chrome.storage.local.set({ [PREVIEW_REF_KEY]: ref });
    await chrome.storage.local.remove("rockwellPreviewPayload");
    return ref;
  }

  async function setPreviewRef(ref) {
    if (!ref?.captureId && !ref?.recordKey) return;
    await chrome.storage.local.set({ [PREVIEW_REF_KEY]: { ...ref, recordKey: ref.recordKey || recordKeyFor(ref.captureId), updatedAt: new Date().toISOString() } });
    await chrome.storage.local.remove("rockwellPreviewPayload");
  }

  async function setPrintCapture(capture, options = {}) {
    const ref = await ensureRecord(capture);
    if (!ref) return null;
    const selection = {
      ...ref,
      title: capture.title || "",
      selectedIds: (capture.messages || []).map((message) => message.id).filter(Boolean),
      options,
      exportedAt: capture.exportedAt || new Date().toISOString()
    };
    await chrome.storage.local.set({ [PRINT_REF_KEY]: selection });
    await chrome.storage.local.remove("rockwellPrintPayload");
    return selection;
  }

  async function getPrintPayload() {
    const stored = await chrome.storage.local.get([PRINT_REF_KEY, "rockwellPrintPayload"]);
    const legacy = stored.rockwellPrintPayload;
    if (legacy?.capture?.messages) return legacy;
    if (legacy?.messages) return { capture: legacy, options: {} };
    const ref = stored[PRINT_REF_KEY];
    const base = await loadRecord(ref);
    if (!base) return null;
    const selected = Array.isArray(ref?.selectedIds) && ref.selectedIds.length ? new Set(ref.selectedIds) : null;
    const messages = selected ? (base.messages || []).filter((message) => selected.has(message.id)) : (base.messages || []);
    const capture = {
      ...base,
      title: ref?.title || base.title,
      messages,
      characterCount: messages.reduce((sum, message) => sum + (message.plainText?.length || 0), 0),
      userMessageCount: messages.filter((message) => message.role === "user").length,
      assistantMessageCount: messages.filter((message) => message.role === "assistant").length,
      imageCount: messages.reduce((sum, message) => sum + (message.blocks || []).filter((block) => block.type === "image").length, 0),
      attachmentCount: messages.reduce((sum, message) => sum + (message.blocks || []).filter((block) => block.type === "attachment").length, 0),
      exportedAt: ref?.exportedAt || new Date().toISOString()
    };
    return { capture: await hydrateMedia(capture), options: ref?.options || {} };
  }

  async function clearPointers() {
    await chrome.storage.local.remove([LAST_REF_KEY, PREVIEW_REF_KEY, PRINT_REF_KEY, ...LEGACY_KEYS]);
  }

  async function deleteCapture(ref) {
    const captureId = ref?.captureId || ref?.id || "";
    const recordKey = ref?.recordKey || recordKeyFor(captureId);
    if (recordKey) await chrome.storage.local.remove(recordKey);
    if (captureId) { try { await chrome.runtime.sendMessage({ type: "ROCKWELL_DELETE_CAPTURE_MEDIA", captureId }); } catch {} }
  }

  globalThis.RockwellCaptureStore = {
    HISTORY_RECORD_PREFIX,
    LAST_REF_KEY,
    PREVIEW_REF_KEY,
    PRINT_REF_KEY,
    recordKeyFor,
    loadRecord,
    hydrateMedia,
    ensureRecord,
    getLastCapture,
    getPreviewCapture,
    setLastCapture,
    setPreviewCapture,
    setPreviewRef,
    setPrintCapture,
    getPrintPayload,
    clearPointers,
    deleteCapture
  };
})();
