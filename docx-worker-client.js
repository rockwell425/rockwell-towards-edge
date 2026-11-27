(() => {
  "use strict";
  let worker = null, seq = 0;
  const pending = new Map();
  function failAll(error) { for (const job of pending.values()) job.reject(error); pending.clear(); }
  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(chrome.runtime.getURL("docx-worker.js"));
    worker.addEventListener("message", (event) => {
      const msg = event.data || {}, job = pending.get(msg.id);
      if (!job) return;
      if (msg.type === "progress") { try { job.onProgress?.({ phase: msg.phase || "working", progress: Number(msg.progress) || 0, detail: msg.detail || "" }); } catch {} return; }
      pending.delete(msg.id); job.abortCleanup?.();
      if (!msg.ok) job.reject(Object.assign(new Error(msg.error || "DOCX worker failed"), { name: msg.cancelled ? "AbortError" : "Error" }));
      else job.resolve(new Blob([msg.buffer], { type: msg.mime || "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    });
    worker.addEventListener("error", (event) => { const error = new Error(event.message || "DOCX worker crashed"); failAll(error); worker?.terminate(); worker = null; });
    return worker;
  }
  function buildDocx(capture, options = {}) {
    return new Promise((resolve, reject) => {
      const id = `rw-docx-${Date.now()}-${++seq}`;
      const { onProgress, signal, ...workerOptions } = options || {};
      if (signal?.aborted) return reject(Object.assign(new Error("DOCX export cancelled"), { name: "AbortError" }));
      const abort = () => cancel(id, true);
      if (signal) signal.addEventListener("abort", abort, { once: true });
      pending.set(id, { resolve, reject, onProgress, abortCleanup: () => signal?.removeEventListener("abort", abort) });
      try { ensureWorker().postMessage({ type: "build", id, capture, options: workerOptions }); }
      catch (error) { pending.delete(id); signal?.removeEventListener("abort", abort); reject(error); }
    });
  }
  function cancel(id, hard = false) {
    const job = pending.get(id); if (!job) return false;
    pending.delete(id); job.abortCleanup?.();
    try { worker?.postMessage({ type: "cancel", id }); } catch {}
    job.reject(Object.assign(new Error("DOCX export cancelled"), { name: "AbortError" }));
    if (hard) { worker?.terminate(); worker = null; failAll(Object.assign(new Error("DOCX worker reset after cancellation"), { name: "AbortError" })); }
    return true;
  }
  function reset() { worker?.terminate(); worker = null; failAll(new Error("DOCX worker reset")); }
  globalThis.RockwellDocxWorker = { version: "0.8.0", buildDocx, cancel, reset, pendingCount: () => pending.size };
})();
