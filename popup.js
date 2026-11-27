(() => {
  "use strict";
  const core = globalThis.RockwellTowardsExportCore;
  const SUPPORTED_HOSTS = new Set(["chatgpt.com", "chat.openai.com", "claude.ai", "gemini.google.com", "chat.deepseek.com", "deepseek.com", "www.deepseek.com", "chatglm.cn", "www.chatglm.cn"]);
  const ui = Object.fromEntries(Array.from(document.querySelectorAll("[id]")).map((node) => [node.id, node]));
  const docxOptions = { template: "reading", pageSize: "A4", showMetadata: true, showHeader: true, showMessageNumbers: true, marginMm: 15 };
  let tabId = null;
  let capture = null;
  let diagnostics = null;
  let supported = false;

  function setStatus(kind, title, detail) {
    ui.statusDot.className = `status-dot ${kind || ""}`.trim();
    ui.platformText.textContent = title;
    ui.conversationText.textContent = detail;
  }

  function setBusy(busy) {
    ui.captureButton.disabled = busy || !supported;
    ui.autoScroll.disabled = busy;
    ui.stopButton.hidden = !busy;
    for (const key of ["docxButton", "pdfButton", "copyButton", "previewButton", "clearButton"]) ui[key].disabled = busy || !capture;
    ui.diagnoseButton.disabled = busy || !supported;
  }

  function elapsed(ms = 0) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  }

  function renderProgress(payload = {}) {
    const { phase, current = 0, total = 1, detail = "", stats = {}, elapsedMs = 0 } = payload;
    ui.progressWrap.hidden = false;
    let pct = Math.max(3, Math.min(100, Math.round(current / Math.max(total, 1) * 100)));
    if (phase === "archive") pct = 8;
    if (phase === "up") pct = Math.min(47, 5 + Math.round(current / Math.max(total, 1) * 42));
    if (phase === "down") pct = Math.min(96, 50 + Math.round(current / Math.max(total, 1) * 46));
    if (["done", "cancelled", "timeout", "quick"].includes(phase)) pct = 100;
    ui.progressBar.style.width = `${pct}%`;
    ui.progressText.textContent = detail || "处理中";
    ui.elapsedText.textContent = elapsed(elapsedMs);
    ui.liveTotal.textContent = stats.total || 0;
    ui.liveUser.textContent = stats.user || 0;
    ui.liveAssistant.textContent = stats.assistant || 0;
  }

  async function activeTab() { return (await chrome.tabs.query({ active: true, currentWindow: true }))[0] || null; }
  const disconnected = (error) => /Receiving end does not exist|Could not establish connection|message port closed/i.test(error?.message || String(error || ""));
  async function send(message) { if (!tabId) throw new Error("未找到当前标签页。"); return chrome.tabs.sendMessage(tabId, message); }

  async function ensureContentScript() {
    try { if ((await send({ type: "ROCKWELL_PING" }))?.ok) return; } catch (error) { if (!disconnected(error)) throw error; }
    await chrome.scripting.executeScript({ target: { tabId }, files: ["platform-adapters.js", "content-core.js", "content.js"] });
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (!(await send({ type: "ROCKWELL_PING" }))?.ok) throw new Error("页面脚本注入失败。请确认这是受支持的 AI 对话页面。");
  }
  async function request(message) { await ensureContentScript(); return send(message); }

  function renderCapture() {
    if (!capture) return;
    ui.resultCard.hidden = false;
    ui.messageCount.textContent = (capture.messages?.length || 0).toLocaleString("zh-CN");
    ui.characterCount.textContent = (capture.characterCount || 0).toLocaleString("zh-CN");
    const labels = { complete: "完整", cancelled: "已停止", timeout: "部分", incomplete: "不完整", unverified: "未校验", "in-progress": "进行中" };
    ui.captureTime.textContent = labels[capture.captureStatus] || "已保存";
    let media = ` · 图片 ${capture.imageCount || 0}`;
    if (Number.isFinite(capture.embeddedImageCount)) media += `（嵌入 ${capture.embeddedImageCount || 0}${capture.failedImageCount ? ` / 失败 ${capture.failedImageCount}` : ""}）`;
    media += ` / 文件 ${capture.attachmentCount || 0}`;
    const completeness = capture.diagnostics?.completeness;
    const completeText = completeness?.expectedMessageCount ? ` · 完整性 ${capture.messages?.length || 0}/${completeness.expectedMessageCount}${completeness.extraMessageCount ? `（额外 ${completeness.extraMessageCount}）` : ""}` : capture.platformId === "chatgpt" ? " · 完整性未校验" : "";
    setStatus(capture.partial ? "busy" : "ready", capture.modelLabel || capture.platform || "AI", `${capture.title || "当前对话"} · 用户 ${capture.userMessageCount || 0} / AI ${capture.assistantMessageCount || 0}${media}${completeText}`);
    setBusy(false);
  }

  async function restoreForUrl(url) {
    const last = await globalThis.RockwellCaptureStore.getLastCapture();
    const { rockwellActiveCapture } = await chrome.storage.local.get("rockwellActiveCapture");
    if (last?.sourceUrl === url && Array.isArray(last.messages)) capture = last;
    else if (rockwellActiveCapture?.sourceUrl === url && Array.isArray(rockwellActiveCapture.payload?.messages)) capture = rockwellActiveCapture.payload;
    if (capture) renderCapture();
  }

  async function init() {
    try {
      const tab = await activeTab();
      tabId = tab?.id || null;
      let host = "";
      try { host = new URL(tab?.url || "").hostname.toLowerCase(); } catch {}
      supported = SUPPORTED_HOSTS.has(host);
      if (!supported) { setStatus("error", "当前页面不受支持", "请打开 ChatGPT、Claude、Gemini、DeepSeek 或智谱清言的具体对话。"); setBusy(false); return; }
      const status = await request({ type: "ROCKWELL_GET_STATUS", options: { extractionMode: "auto" } });
      if (!status?.ok || !status.supported) throw new Error("没有在当前页面识别到受支持的 AI 对话。");
      const media = status.imageCount || status.attachmentCount ? ` · 图片 ${status.imageCount || 0} / 文件 ${status.attachmentCount || 0}` : "";
      setStatus("ready", status.modelLabel || status.platform, `${status.title || "当前对话"} · 当前可见 ${status.visibleMessageCount || 0} 条${media}`);
      diagnostics = status.diagnostics || null;
      setBusy(Boolean(status.captureActive));
      await restoreForUrl(tab?.url || "");
      if (status.captureActive) { setBusy(true); setStatus("busy", "捕获仍在运行", "可点击“立即停止”；已经读取的内容会被保留。"); }
    } catch (error) {
      supported = false;
      setStatus("error", "无法连接当前对话", error?.message || String(error));
      setBusy(false);
    }
  }

  async function startCapture() {
    setBusy(true); capture = null; ui.resultCard.hidden = true;
    const autoScroll = ui.autoScroll.checked;
    setStatus("busy", autoScroll ? "正在读取整段对话" : "正在读取当前内容", autoScroll ? "会自动滚动页面；需要时可随时停止。" : "只读取网页已经加载的消息。");
    renderProgress({ phase: "prepare", detail: "准备读取页面", stats: {}, elapsedMs: 0 });
    try {
      const speed = ui.speedMode?.value || "balanced";
      const response = await request({ type: "ROCKWELL_CAPTURE", options: {
        autoScroll, extractionMode: "auto", speedMode: speed, mediaMode: ui.mediaMode?.value || "standard",
        includeUserImages: ui.includeUserImages?.checked !== false, includeAiImages: ui.includeAiImages?.checked !== false,
        includeAttachments: ui.includeAttachments?.checked !== false, modelLabelOverride: ui.modelOverride?.value?.trim() || "",
        maxDurationMs: speed === "complete" ? 1_800_000 : speed === "fast" ? 600_000 : 1_200_000
      }});
      if (!response?.ok) throw new Error(response?.error || "抓取失败。");
      capture = response.payload; renderCapture(); ui.footerNote.textContent = "捕获完成 · 请选择 DOCX 或 PDF";
    } catch (error) { setStatus("error", "抓取失败", error?.message || String(error)); setBusy(false); }
  }

  async function stopCapture() {
    ui.stopButton.disabled = true; ui.stopButton.textContent = "正在停止…";
    try {
      const response = await request({ type: "ROCKWELL_CANCEL_CAPTURE" });
      if (!response?.ok) throw new Error(response?.error || "无法停止任务。");
      setStatus("busy", "正在停止", `正在整理已读取的 ${response.messageCount || 0} 条消息。`);
    } catch (error) { setStatus("error", "停止失败", error?.message || String(error)); }
    finally { setTimeout(() => { ui.stopButton.disabled = false; ui.stopButton.textContent = "立即停止"; }, 700); }
  }

  async function exportDocx() {
    if (!capture?.messages?.length) return;
    ui.docxButton.disabled = true; ui.docxButton.textContent = "正在生成…";
    try {
      const hydrated = await globalThis.RockwellCaptureStore.hydrateMedia(capture);
      const blob = await core.buildDocx(hydrated, docxOptions);
      core.download(blob, `${core.dateStamp(capture.capturedAt)}_${core.safeName(capture.title)}_RockwellTowards.docx`);
      ui.footerNote.textContent = "DOCX 已生成（后台线程）";
    } catch (error) { setStatus("error", "DOCX 生成失败", error?.message || String(error)); }
    finally { ui.docxButton.disabled = false; ui.docxButton.textContent = "导出 DOCX"; }
  }

  async function exportPdf() { if (capture?.messages?.length) { await globalThis.RockwellCaptureStore.setPrintCapture(capture, docxOptions); await chrome.tabs.create({ url: chrome.runtime.getURL("print.html") }); } }
  async function copyMarkdown() { if (capture?.messages?.length) { await navigator.clipboard.writeText(core.markdown(capture, docxOptions)); ui.footerNote.textContent = "Markdown 已复制"; } }
  async function openPreview() { if (capture) { await globalThis.RockwellCaptureStore.setPreviewCapture(capture); await chrome.tabs.create({ url: chrome.runtime.getURL("preview.html") }); } }

  function diagnosticText(report) {
    if (!report) return "没有检查结果。";
    return [`平台：${report.platform}`, `页面：${report.hostname}`, `识别方式：${report.extractor}`, `候选节点：${report.candidateNodes}`, `成功识别：${report.recognizedMessages}`, `用户消息：${report.userMessages}`, `AI 消息：${report.assistantMessages}`, `模型标识：${report.detectedModelLabel || "未识别"}`, `图片：${report.imageBlocks || 0}`, `附件：${report.attachmentBlocks || 0}`, `重复候选：${report.duplicateCandidates}`, "", "选择器计数：", ...(report.selectorCounts || []).map((item) => `${String(item.count).padStart(3, " ")}  ${item.role}  ${item.selector}`)].join("\n");
  }

  async function diagnose() {
    try {
      const response = await request({ type: "ROCKWELL_DIAGNOSE", options: { extractionMode: "auto" } });
      if (!response?.ok) throw new Error(response?.error || "检查失败。");
      diagnostics = response.report; ui.diagnosticText.textContent = diagnosticText(diagnostics); ui.diagnosticBox.open = true; ui.copyDiagnosticButton.disabled = false; ui.downloadDiagnosticButton.disabled = false;
    } catch (error) { setStatus("error", "兼容性检查失败", error?.message || String(error)); }
  }

  async function clearResult() { capture = null; ui.resultCard.hidden = true; ui.progressWrap.hidden = true; await globalThis.RockwellCaptureStore.clearPointers(); setBusy(false); setStatus("ready", "结果已清除", "可以开始新的捕获。"); ui.footerNote.textContent = "本地处理 · 不上传对话正文"; }

  chrome.runtime.onMessage.addListener((message) => { if (message?.type === "ROCKWELL_CAPTURE_PROGRESS") renderProgress(message.payload); });
  ui.captureButton.addEventListener("click", startCapture);
  ui.stopButton.addEventListener("click", stopCapture);
  ui.docxButton.addEventListener("click", exportDocx);
  ui.pdfButton.addEventListener("click", exportPdf);
  ui.copyButton.addEventListener("click", copyMarkdown);
  ui.previewButton.addEventListener("click", openPreview);
  ui.clearButton.addEventListener("click", clearResult);
  ui.diagnoseButton.addEventListener("click", diagnose);
  ui.copyDiagnosticButton.addEventListener("click", async () => { await navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2)); ui.footerNote.textContent = "检查报告已复制"; });
  ui.downloadDiagnosticButton.addEventListener("click", () => { if (diagnostics) core.download(new Blob([JSON.stringify(diagnostics, null, 2)], { type: "application/json;charset=utf-8" }), `RockwellTowards-diagnostic-${Date.now()}.json`); });
  init();
})();
