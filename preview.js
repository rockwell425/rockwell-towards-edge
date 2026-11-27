(() => {
  "use strict";
  const core = globalThis.RockwellTowardsExportCore;
  const ui = Object.fromEntries(Array.from(document.querySelectorAll("[id]")).map((node) => [node.id, node]));
  let capture = null;
  let selected = new Set();
  const virtual = { rowHeight: 198, overscan: 8, indices: [], bound: false, scheduled: false };

  function toast(text) { ui.toast.textContent = text; ui.toast.hidden = false; clearTimeout(toast.timer); toast.timer = setTimeout(() => { ui.toast.hidden = true; }, 2600); }
  function blockTags(message) { const names = { heading: "标题", paragraph: "段落", code: "代码", quote: "引用", list: "列表", table: "表格", image: "图片", attachment: "附件", separator: "分隔线" }; return [...new Set((message.blocks || []).map((b) => names[b.type] || b.type))]; }
  function options() { return { template: ui.templateSelect.value, pageSize: ui.pageSizeSelect.value, showMetadata: ui.metadataCheck.checked, showHeader: ui.headerCheck.checked, showMessageNumbers: ui.numbersCheck.checked, marginMm: Number(ui.marginSelect.value) }; }
  function selectedCapture() { const messages = (capture.messages || []).filter((m) => selected.has(m.id)); const sliced = core.sliceCapture(capture, messages); return { ...sliced, title: ui.titleInput.value.trim() || capture.title, messages, exportedAt: new Date().toISOString() }; }

  function updateStats() {
    if (!capture) return;
    const current = selectedCapture(); const count = current.messages.length;
    ui.selectedCount.textContent = count.toLocaleString("zh-CN"); ui.selectedUser.textContent = current.userMessageCount.toLocaleString("zh-CN"); ui.selectedAssistant.textContent = current.assistantMessageCount.toLocaleString("zh-CN"); ui.selectedCharacters.textContent = current.characterCount.toLocaleString("zh-CN");
    const charsPerPage = ui.templateSelect.value === "compact" ? 2600 : ui.templateSelect.value === "original" ? 1500 : 1900;
    ui.estimatedPages.textContent = Math.max(1, Math.ceil(current.characterCount / charsPerPage)).toLocaleString("zh-CN");
    ui.estimatedSize.textContent = `${Math.max(18, Math.round(current.characterCount * .013 + count * .8)).toLocaleString("zh-CN")} KB`;
    ui.docxButton.disabled = ui.pdfButton.disabled = ui.copyMarkdownButton.disabled = count === 0;
  }

  function createCard(message, originalIndex) {
    const card = document.createElement("article"); card.className = `message-card ${message.role} rw-virtual-card`; card.dataset.messageId = message.id || "";
    const check = document.createElement("input"); check.type = "checkbox"; check.checked = selected.has(message.id); check.dataset.messageId = message.id || ""; check.setAttribute("aria-label", `选择第 ${originalIndex + 1} 条消息`);
    check.addEventListener("change", () => { check.checked ? selected.add(message.id) : selected.delete(message.id); updateStats(); });
    const main = document.createElement("div"); main.className = "message-main";
    const meta = document.createElement("div"); meta.className = "message-meta";
    const role = document.createElement("div"); role.className = "role"; role.textContent = message.role === "user" ? "用户" : message.modelLabel || capture.modelLabel || capture.platform || "AI";
    const chars = document.createElement("span"); chars.className = "chars"; chars.textContent = `#${originalIndex + 1} · ${(message.plainText?.length || 0).toLocaleString("zh-CN")} 字符`; meta.append(role, chars);
    const snippet = document.createElement("div"); snippet.className = "snippet"; snippet.textContent = (message.plainText || "").slice(0, 1200) + (message.plainText?.length > 1200 ? "\n…" : "");
    const tags = document.createElement("div"); tags.className = "block-tags"; blockTags(message).forEach((name) => { const tag = document.createElement("span"); tag.textContent = name; tags.appendChild(tag); }); snippet.appendChild(tags); main.append(meta, snippet); card.append(check, main); return card;
  }

  function filteredIndices() {
    const query = ui.searchInput.value.trim().toLowerCase(); const result = [];
    (capture?.messages || []).forEach((message, index) => { if (!query || (message.plainText || "").toLowerCase().includes(query)) result.push(index); });
    return result;
  }

  function paint() {
    if (!capture) return;
    const indices = virtual.indices; const height = Math.max(1, ui.messageList.clientHeight || 720);
    const first = Math.max(0, Math.floor(ui.messageList.scrollTop / virtual.rowHeight) - virtual.overscan);
    const count = Math.ceil(height / virtual.rowHeight) + virtual.overscan * 2; const last = Math.min(indices.length, first + count);
    ui.messageList.textContent = "";
    const canvas = document.createElement("div"); canvas.className = "rw-virtual-canvas"; canvas.style.height = `${Math.max(1, indices.length * virtual.rowHeight)}px`;
    const fragment = document.createDocumentFragment();
    for (let position = first; position < last; position += 1) { const index = indices[position]; const card = createCard(capture.messages[index], index); card.style.transform = `translateY(${position * virtual.rowHeight}px)`; fragment.appendChild(card); }
    canvas.appendChild(fragment); ui.messageList.appendChild(canvas);
    ui.visibleCount.textContent = indices.length ? `窗口 ${first + 1}-${last} / 命中 ${indices.length} / 总计 ${capture.messages?.length || 0} 条` : `命中 0 / 总计 ${capture.messages?.length || 0} 条`;
  }

  function schedulePaint() { if (virtual.scheduled) return; virtual.scheduled = true; requestAnimationFrame(() => { virtual.scheduled = false; paint(); }); }
  function render(reset = false) {
    virtual.indices = filteredIndices(); if (reset) ui.messageList.scrollTop = 0;
    if (!virtual.bound) { virtual.bound = true; ui.messageList.addEventListener("scroll", schedulePaint, { passive: true }); window.addEventListener("resize", schedulePaint, { passive: true }); }
    paint();
  }

  function selectWhere(predicate) { selected.clear(); (capture.messages || []).forEach((message) => { if (predicate(message)) selected.add(message.id); }); render(false); updateStats(); }
  globalThis.RockwellPreviewSelection = { getSelectedIds: () => Array.from(selected), setSelectedIds: (ids) => { selected = new Set(Array.isArray(ids) ? ids : []); render(false); updateStats(); } };

  async function exportDocx() {
    const current = await globalThis.RockwellCaptureStore.hydrateMedia(selectedCapture()); if (!current.messages.length) return;
    const split = Number(ui.splitSelect.value) || 0;
    const chunks = split ? Array.from({ length: Math.ceil(current.messages.length / split) }, (_, index) => current.messages.slice(index * split, (index + 1) * split)) : [current.messages];
    ui.docxButton.disabled = true; ui.docxButton.textContent = "正在生成…";
    try {
      for (let index = 0; index < chunks.length; index += 1) {
        const part = { ...current, ...core.sliceCapture(current, chunks[index]), messages: chunks[index] };
        const blob = await core.buildDocx(part, options());
        const suffix = chunks.length > 1 ? `_第${String(index + 1).padStart(2, "0")}卷` : "";
        core.download(blob, `${core.dateStamp(current.capturedAt)}_${core.safeName(current.title)}${suffix}_RockwellTowards.docx`);
        if (chunks.length > 1) await new Promise((resolve) => setTimeout(resolve, 300));
      }
      toast(chunks.length > 1 ? `已生成 ${chunks.length} 个 DOCX 分卷` : "DOCX 已生成");
    } catch (error) { toast(`DOCX 生成失败：${error?.message || error}`); }
    finally { ui.docxButton.disabled = false; ui.docxButton.textContent = "导出 DOCX"; }
  }

  async function exportPdf() { const current = selectedCapture(); if (current.messages.length) { await globalThis.RockwellCaptureStore.setPrintCapture(current, options()); await chrome.tabs.create({ url: chrome.runtime.getURL("print.html") }); } }
  async function copyMarkdown() { await navigator.clipboard.writeText(core.markdown(selectedCapture(), options())); toast("Markdown 已复制到剪贴板"); }

  async function init() {
    capture = await globalThis.RockwellCaptureStore.getPreviewCapture();
    if (!capture?.messages) { ui.messageList.innerHTML = '<p class="loading">没有找到捕获结果。请返回 AI 对话页面，从扩展重新捕获。</p>'; return; }
    selected = new Set(capture.messages.map((message) => message.id));
    ui.titleInput.value = capture.title || `${capture.platform || "AI"} 对话`;
    ui.conversationTitle.textContent = capture.title || "对话预览";
    ui.conversationMeta.textContent = [capture.platform || "AI", capture.modelLabel || "", `${capture.messages.length} 条消息`, `图片 ${capture.imageCount || 0} / 文件 ${capture.attachmentCount || 0}`, new Date(capture.capturedAt).toLocaleString("zh-CN")].filter(Boolean).join(" · ");
    ui.captureStatus.textContent = `捕获状态：${capture.partial ? "部分结果" : "完整结果"}；去重记录 ${capture.duplicateCount || 0} 次。`;
    ui.partialWarning.hidden = !capture.partial; render(true); updateStats();
  }

  ui.searchInput.addEventListener("input", () => render(true));
  ui.titleInput.addEventListener("input", () => { ui.conversationTitle.textContent = ui.titleInput.value || "对话预览"; });
  [ui.templateSelect, ui.pageSizeSelect, ui.marginSelect, ui.metadataCheck, ui.headerCheck, ui.numbersCheck, ui.splitSelect].forEach((node) => node.addEventListener("change", updateStats));
  ui.selectAllButton.addEventListener("click", () => selectWhere(() => true));
  ui.selectNoneButton.addEventListener("click", () => selectWhere(() => false));
  ui.selectUserButton.addEventListener("click", () => selectWhere((message) => message.role === "user"));
  ui.selectAssistantButton.addEventListener("click", () => selectWhere((message) => message.role === "assistant"));
  ui.docxButton.addEventListener("click", exportDocx); ui.pdfButton.addEventListener("click", exportPdf); ui.copyMarkdownButton.addEventListener("click", copyMarkdown);
  init();
})();
