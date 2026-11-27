(() => {
  "use strict";

  function safeName(value) {
    return String(value || "AI 对话")
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 90) || "AI 对话";
  }

  function dateStamp(value) {
    const date = new Date(value || Date.now());
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  const textOf = (item) => typeof item === "string" ? item : item?.text || "";
  const escapeTable = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, "<br>");

  function runsMarkdown(runs, fallback = "") {
    if (!Array.isArray(runs) || !runs.length) return fallback;
    return runs.map((run) => {
      let text = String(run.text || "");
      if (!text) return "";
      if (run.code) text = `\`${text.replace(/`/g, "\\`")}\``;
      if (run.bold) text = `**${text}**`;
      if (run.italics) text = `*${text}*`;
      if (run.href) text = `[${text}](${run.href})`;
      return text;
    }).join("");
  }

  function blockMarkdown(block = {}) {
    switch (block.type) {
      case "heading": return `${"#".repeat(Math.min(6, Math.max(1, block.level || 2)))} ${runsMarkdown(block.runs, block.text || "")}`;
      case "paragraph": return runsMarkdown(block.runs, block.text || "");
      case "code": return `\`\`\`\n${block.text || ""}\n\`\`\``;
      case "quote": return runsMarkdown(block.runs, block.text || "").split("\n").map((line) => `> ${line}`).join("\n");
      case "list": return (block.items || []).map((item, index) => `${block.ordered ? `${index + 1}.` : "-"} ${runsMarkdown(item?.runs, textOf(item))}`).join("\n");
      case "table": {
        const rows = block.rows || [];
        if (!rows.length) return "";
        const width = Math.max(...rows.map((row) => row.length));
        const normalized = rows.map((row) => Array.from({ length: width }, (_, index) => escapeTable(row[index] || "")));
        return [normalized[0], Array.from({ length: width }, () => "---"), ...normalized.slice(1)].map((row) => `| ${row.join(" | ")} |`).join("\n");
      }
      case "image": return block.src ? `![${block.alt || "图片"}](${block.src})` : `*[图片：${block.alt || "图片"}]*`;
      case "attachment": return block.href ? `[附件：${block.name || "未命名文件"}](${block.href})${block.size ? ` · ${block.size}` : ""}` : `**附件：${block.name || "未命名文件"}**${block.size ? ` · ${block.size}` : ""}`;
      case "separator": return "---";
      default: return block.text || "";
    }
  }

  function markdown(capture, options = {}) {
    const showMetadata = options.showMetadata !== false;
    const showNumbers = options.showMessageNumbers !== false;
    const lines = [`# ${capture.title || `${capture.platform || "AI"} 对话`}`, ""];
    const messages = capture.messages || [];
    if (showMetadata) {
      lines.push(
        `- 平台：${capture.platform || "AI"}`,
        `- 模型标识：${capture.modelLabel || capture.platform || "AI"}`,
        `- 图片：${capture.imageCount ?? messages.reduce((n, m) => n + (m.blocks || []).filter((b) => b.type === "image").length, 0)} 张`,
        `- 文件：${capture.attachmentCount ?? messages.reduce((n, m) => n + (m.blocks || []).filter((b) => b.type === "attachment").length, 0)} 个`,
        `- 捕获时间：${new Date(capture.capturedAt || Date.now()).toLocaleString("zh-CN")}`,
        `- 捕获状态：${capture.partial ? "部分结果" : "完整结果"}`,
        `- 来源：${capture.sourceUrl || ""}`,
        ""
      );
    }
    messages.forEach((message, index) => {
      const role = message.role === "user" ? "用户" : message.modelLabel || capture.modelLabel || capture.platform || "AI";
      lines.push(`## ${showNumbers ? `${index + 1}. ` : ""}${role}`, "");
      for (const block of message.blocks || []) {
        const text = blockMarkdown(block);
        if (text) lines.push(text, "");
      }
    });
    return `${lines.join("\n").trim()}\n`;
  }

  function sliceCapture(capture, messages) {
    return {
      ...capture,
      messages,
      characterCount: messages.reduce((sum, message) => sum + (message.plainText?.length || 0), 0),
      userMessageCount: messages.filter((message) => message.role === "user").length,
      assistantMessageCount: messages.filter((message) => message.role === "assistant").length,
      imageCount: messages.reduce((sum, message) => sum + (message.blocks || []).filter((block) => block.type === "image").length, 0),
      attachmentCount: messages.reduce((sum, message) => sum + (message.blocks || []).filter((block) => block.type === "attachment").length, 0)
    };
  }

  async function buildDocx(capture, options = {}) {
    if (!globalThis.RockwellDocxWorker?.buildDocx) throw new Error("DOCX Worker 未加载");
    return globalThis.RockwellDocxWorker.buildDocx(capture, options);
  }

  globalThis.RockwellTowardsExportCore = { version: "0.8.0", safeName, dateStamp, download, markdown, blockMarkdown, sliceCapture, buildDocx };
})();
