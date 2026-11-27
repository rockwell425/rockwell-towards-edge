# Changelog

## v1.0.0 — 首个正式版（2026-09-26）

代码与 v0.8.0 保持一致，无功能性改动；本版收口文档与发布流程：

- 恢复完整 README：核心架构说明、安装与升级、推荐测试步骤、模型名称说明、已知边界、隐私与许可证。
- 恢复完整版本历史：v0.3.2 至 v1.0.0 的变更记录并入本文件，不再以“见历史源码”截断。
- 恢复源码包发布：随包提供 `tests/` 自动化测试脚本与 `TEST-REPORT.md`。
- 测试适配三层内容脚本架构：`test-chatgpt-archive`、`test-chatgpt-media`、`test-chatgpt-scale`、`test-media-externalize` 改为在同一上下文依序加载 `platform-adapters.js` 与 `content-core.js` 后再评估 `content.js`；7/7 全部通过（5000 条合成消息档案解析约 86 ms、Collector 约 137 ms）。
- manifest 版本号升级为 1.0.0。

## v0.8.0

- 捕获核心模块化：新增 `content-core.js`（`RockwellCaptureCore`），滚动工具与 MessageCollector 类从 `content.js` 独立，`content.js` 负责平台无关的捕获接线。
- 为 DOCX Worker 增加进度与取消能力（`docx-worker.js` / `docx-worker-client.js` 扩展）。
- 完成跨平台 Fixture 回归（见 v1.0.0 测试适配说明）。
- 继续兼容 v0.6.0 CaptureStore、IndexedDB 媒体、历史记录和旧存储迁移。
- 注：v0.7.0 与 v0.8.0 发布包内的 CHANGELOG 正文曾互为复制，以上依据两版 manifest 描述与包内文件差异校正。

## v0.7.0 — 平台 Adapter、DOCX Worker 与固定窗口虚拟预览

- 新增独立 `platform-adapters.js`：平台域名、消息选择器、标题与模型选择器从捕获核心中解耦，并保留 v0.6.0 fallback。
- DOCX 生成迁移到 `docx-worker.js` Web Worker；去除 popup/preview 内重复 DOCX bundle，`popup.js` 与 `preview.js` 变为轻量控制器，导出公共逻辑集中到 `export-utils.js`；弹窗、预览、批量工作台共享同一 Worker 客户端，主线程只负责 UI 与下载。
- 高级预览改为固定窗口虚拟列表：无论命中多少消息，DOM 中只保留视口附近几十条卡片。
- 搜索直接对消息数组过滤，滚动窗口按需渲染；选择状态继续独立保存。
- 继续兼容 v0.6.0 CaptureStore、IndexedDB 媒体、历史记录和旧存储迁移。

## v0.6.0 — CaptureStore、Blob 媒体库与长对话架构优化

- 完整 capture 改为单一 history record，Last / Preview / Print 仅保存引用。
- 图片从 history Base64 正文外置到 IndexedDB Blob 媒体库，导出时按需 hydrate。
- MutationObserver 改为增量解析 addedNodes，并保留大批量变更时的全页 fallback。
- checkpoint 可在同一对话下一次捕获时自动恢复。
- 预览页首批只渲染 240 条消息，搜索不再扫描全部 DOM 卡片。
- 批量工作台增加 0–3 次失败重试。
- 后台请求新增 sender 校验、最终重定向 URL 校验与请求头白名单。
- 保留 v0.5.0 存储键兼容读取。

## v0.5.0 — 性能、内存与稳定性优化

- MutationObserver 改为 160ms 防抖，只在新增 DOM 节点时触发补采，降低长对话页面频繁重复扫描。
- MessageCollector 增加 O(1) 用户/AI 消息计数，进度更新不再反复排序和过滤全部消息。
- 媒体 block 比较改为轻量签名，避免对大体积 Base64 图片反复 JSON.stringify。
- 标准图片模式优先 WebP 0.86，并收紧单图读取与 Data URL 目标体积，降低内存和 storage 压力。
- 进行中 checkpoint 降为每 5 秒最多写一次，并剥离图片 Base64，仅保留文本、结构和图片链接用于恢复，显著降低周期性 storage 写入。
- Popup 不再重复写入最终 capture。
- 预览自动保存增加 dirty 标记，无编辑时不再每 10 秒写 storage。
- 后台图片抓取增加 HTTPS 域名白名单，并收紧可转发请求头。
- 发布包移除 `.git`、`legacy`、`tests` 等非运行时内容。
- 版本升级为 0.5.0。

## v0.4.3 — ChatGPT 图片档案与完整性修复

### AI 生成图片与用户图片

- 不再只依赖当前页面中的 `<img>` 节点。
- 解析 ChatGPT 对话档案中的 `image_asset_pointer`、`file-service://`、`sediment://`、图片 URL、附件元数据和工具结果媒体。
- 支持从 `tool/image_gen` 一类隐藏工具消息中提取图片，并合并到对应的可见 AI 回复中。
- 支持只有图片、没有正文的 AI 回复和用户消息。
- 对图片资源 ID 尝试 ChatGPT 文件下载接口，再回退到签名图片 URL。
- 图片结果区显示：发现数量、真正嵌入数量和失败数量。
- 用户发送图片与 AI 生成/回复图片仍可分别开关。

### 长对话完整性

- 捕获开始时读取活动分支，滚动补充页面格式和媒体，结束前再次刷新活动分支。
- 修复最新一条消息尚未写入首次档案请求时出现的 `124/123` 一类错误。
- 只有“实际消息数等于预期消息数且无缺失”时才标记为完整。
- 额外页面消息会单独记录，不再在数量不一致时声称完整。

### 模型名称

- 保留具体模型识别与手动覆盖功能。
- 支持 `GPT-5.6 Thinking`、`GPT-5.4 Thinking`、`GPT-5.6 Sol` 等名称汇总显示。

### 兼容

- 版本升级为 0.4.3。
- 保留 v0.4.x 的最近记录、批量任务和界面设置。

## v0.4.0 – v0.4.2（未单独存档）

- 此阶段引入最近记录、批量任务和界面设置；v0.4.3 起完整保留。依据 v0.4.3 的兼容记录回溯整理。

## v0.3.2（2026-07-17，最早存档版本）

- 首个存档版本：支持 ChatGPT（chatgpt.com）、Claude（claude.ai）、Gemini（gemini.google.com）、DeepSeek（chat.deepseek.com）、智谱清言（chatglm.cn）五个平台的网页对话捕获。
- 导出 DOCX、PDF（打印）、Markdown；捕获用户上传的文件/附件卡片、用户上传图片与 AI 生成图片，包括只有图片没有文字的消息。
- DOCX 优先嵌入图片本体；无法取得图片数据时保留图片说明和原图链接。
- DOCX 库内联在 popup.js / preview.js 中（单文件打包）；尚无 background 服务、批量工作台与最近记录。
