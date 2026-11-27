# RockwellTowards v1.0.0

RockwellTowards 是面向 Microsoft Edge / Chromium 的本地 AI 对话导出扩展，支持 ChatGPT、Claude、Gemini、DeepSeek 与智谱清言的对话捕获、整理与 DOCX / PDF / Markdown / JSON 导出，并提供批量任务、最近记录、长对话分卷与完整性校验。

v1.0.0 为首个正式版：功能与 v0.8.0 完全一致（运行时代码无改动），本版收口文档与发布流程——恢复完整 README 与版本历史、恢复源码包与自动化测试发布；测试脚本已适配 v0.8.0 起的三层内容脚本架构，7 项测试全部通过。

## 核心架构

- 平台适配器 `platform-adapters.js`：五家平台的域名、消息 / 标题 / 模型选择器独立维护，捕获核心与平台解耦，并保留 v0.6.0 fallback。
- 捕获核心 `content-core.js` + `content.js`：增量 DOM 捕获（MutationObserver 只解析新增节点）、档案解析与断点恢复。
- DOCX 生成运行在 `docx-worker.js` Web Worker：弹窗、预览、批量工作台共享同一 Worker 客户端，主线程只负责 UI 与下载。
- 高级预览为固定窗口虚拟列表：无论命中多少消息，DOM 中只保留视口附近的卡片。
- CaptureStore 单一数据源：完整正文只存一份 history record，Last / Preview / Print 保存引用；图片外置到 IndexedDB Blob 媒体库，导出时按需 hydrate。

## 安装

1. 完整解压安装 ZIP。
2. 打开 `edge://extensions/`。
3. 开启“开发人员模式”。
4. 停用旧版 RockwellTowards（如有）。
5. 点击“加载解压缩的扩展”，选择解压后的文件夹。
6. 刷新已经打开的 AI 对话页面。

## 从旧版本升级

- v0.6.0 及以上的最近记录、IndexedDB 媒体库和批量任务自动兼容，无需迁移。
- 更早版本（v0.5.0 及以前）的存储键按兼容方式读取，首次使用时自动完成迁移。

## 推荐测试步骤

1. 先选择一条包含 1—3 张 AI 生成图的短对话。
2. 开启“AI 生成/回复图片”与“用户图片”。
3. 图片处理选择“标准图”或“尽量保留高清图”。
4. 捕获后检查图片发现数、嵌入数和失败数。
5. 导出 DOCX，确认图片实体存在。
6. 再测试一条长对话，检查完整性分数与高级预览的搜索、勾选状态。
7. 五个平台（ChatGPT / Claude / Gemini / DeepSeek / 智谱清言）各捕获一条，确认平台识别与模型标签。

## 具体模型名称

工具会汇总对话中识别到的具体模型，例如：

```text
GPT-5.6 Thinking / GPT-5.4 Thinking
```

页面没有公开准确名称时，可在弹窗中手动填写，手动名称按当前对话 URL 保存。

## 已知边界

- 各平台内部对话档案与 DOM 结构可能随网站更新变化，届时捕获与图片解析可能需要跟随适配。
- 已删除、无权限或签名彻底失效的图片无法恢复。
- 平台未把图片资源写入对话档案、页面也未加载时，扩展无法凭空取得实体。

## 版本归档

仓库根目录为 **v1.0.0** 源码。历史版本的安装包/源码包统一放在 [`releases/`](releases/)，旧版源码放在 [`legacy/`](legacy/)。

| 版本 | 安装包 | 源码 |
|---|---|---|
| v1.0.0 | `releases/RockwellTowards-Edge-Install-v1.0.0.zip` | `releases/RockwellTowards-Edge-v1.0.0-source.zip`；根目录 |
| v0.8.0 | `releases/RockwellTowards-Edge-Install-v0.8.0.zip` | — |
| v0.7.0 | `releases/RockwellTowards-Edge-Install-v0.7.0.zip` | — |
| v0.6.0 | `releases/RockwellTowards-Edge-Install-v0.6.0.zip`、`...-Load-This-Folder-v0.6.0.zip` | `releases/RockwellTowards-Edge-v0.6.0-source.zip` |
| v0.5.0 | `releases/RockwellTowards-Edge-Install-v0.5.0.zip`、`...-Load-This-Folder-v0.5.0.zip` | — |
| v0.4.3 | `releases/RockwellTowards-Edge-Load-This-Folder-v0.4.3.zip` | `legacy/v0.4.3/` |
| v0.3.2 | `releases/RockwellTowards-Edge-Install-v0.3.2.zip` | `legacy/v0.3.2/` |

## 下载

两个包都在 [Releases](https://github.com/rockwell425/rockwell-towards-edge/releases) 页面发布：

- **安装包** `RockwellTowards-Edge-Install-v1.0.0.zip` —— 只含运行所需文件，解压后按上面的步骤加载。
- **源码包** `RockwellTowards-Edge-v1.0.0-source.zip` —— 额外包含 `tests/` 自动化测试脚本与 `TEST-REPORT.md`。

## 开发与测试

需要 Node.js。测试脚本使用合成数据，不会读取你的真实对话：

```bash
for t in tests/test-*.js; do node "$t"; done
```

当前 7 项测试全部通过，覆盖后台安全、CaptureStore、ChatGPT 档案、媒体识别 / 解析、5000 条规模性能和图片外置存储，详见源码包中的 `TEST-REPORT.md`。

## 隐私

扩展的整理与导出逻辑在本地运行，不会把对话正文发送到 RockwellTowards 自有服务器。捕获结果会暂存在浏览器扩展的本地 storage，并可导出为本机文件；图片资源仅按用户发起的捕获流程从对应 AI 服务或其资源域名读取。

## 许可证

[MIT](LICENSE) © 2026 rockwell425
