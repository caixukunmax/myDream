# myDream 仓库边界

本仓库保存 Toonflow 框架源码、当前功能扩展及资料库，不保存实际项目画布或运行状态。首次发布使用独立源码快照，不包含原工作目录的 Git 历史。上游项目为 https://github.com/HBAI-Ltd/Toonflow-app ，代码保留原 MIT 许可与署名。

## 纳入版本管理

- `apps/`、`packages/`、`compat/`、`patches/`：框架、节点、工具、Skill、平台适配、配置与构建源码。画布编辑器代码属于框架。
- `docs/`、`.agent/`、`AGENTS.md`：开发文档及约定。
- `apps/web/public/htmlFrame.html`：HTML 节点运行容器。
- `apps/web/public/promptLibrary/`：已登记的提示词、示例预览与来源说明。
- `apps/web/public/directorStyles/`：导演档案、色卡图、提示词及来源说明。
- `apps/web/public/handbooks/`：用光图文手册与 PDF。
- `resources/voiceLibrary/`：452 条通用样音、目录与来源许可说明。已排除 3 条项目角色录音，目录不保留本机绝对来源路径。
- `bun.lock`、各包清单、源码构建配置及上游许可。

资料内容沿用各自来源和许可，根目录 MIT 许可不改变第三方图片、提示词、音频的权利范围。

## 排除版本管理

- `data/`：设置、模型渠道、密钥、项目登记、媒体任务、登录态、CLI 授权缓存、已安装插件和运行素材。
- 实际画布 JSON、工作区文档、角色/场景资产及生成结果。已明确登记在上述资料库中的示例除外。
- `work/`、`workspaces/`、`projects/`、根目录 `assets/`、`backup/`、`.toonflow-runtime/`、`output/`、`outputs/`。
- `node_modules/`、`build/`、`dist/`、`.hutch/` 等依赖、SDK 和生成产物。
- `.env*`（允许脱敏的 `.env.example`）、证书、私钥、数据库、日志及本机编辑器配置。

项目画布文件名可以是任意 JSON 名称，无法通过通配符与源码配置可靠区分。请将实际项目保存在仓库外；新增资料只放入上述明确的资料目录，不把整个运行数据目录加入 Git。

## 安装与资料准备

从仓库根目录执行：

```powershell
bun install --frozen-lockfile
bun run prepare:libraries
bun run dev
```

`prepare:libraries` 只把随仓库提供的声音库复制到默认 `data/assets/voiceLibrary`，也支持显式设置 `TOONFLOW_DATA_DIR`。目标目录已存在时会报错并拒绝覆盖，不读取或迁移其他本机运行数据。中途复制失败时需人工检查目标目录，不自动清理数据。

其他图文资料直接从前端静态目录加载。模型密钥、小云雀登录、本地引擎路径等需要在新机器自行配置。

前端可单独运行 `bun run --cwd apps/web build`。桌面完整构建需要按原开发文档准备 Hutch SDK；服务端打包还需显式执行 `apps/server/scripts/prepareXyqCli.ts` 准备 CLI。源码仓库不提交 SDK、CLI 可执行文件或本机的已安装插件副本。

## 本次发布方式

本发布副本为 `frameworkRepo`，运行中的原工程和其上游远端保持原状。后续开发若仍在原工程进行，应先按本边界同步源码及资料到发布副本，再核对差异、提交并推送，不能复制 `data/` 或整个父目录。

## 本次验证

2026-12-11：按锁文件安装依赖成功（使用 `--ignore-scripts`）；前端生产构建成功；452 条样音的源文件和导入文件 SHA-256 均与目录一致；重复导入拒绝覆盖。待提交清单不包含上述运行目录、实际画布数据、常见密钥格式或超过 50 MiB 的单文件。

前端类型检查未通过：`electrobun.config.ts` 引用的 `.hutch/devkit/api/config/ElectrobunConfig.ts` 不存在。完整桌面和服务端打包未在本次发布中验证。
