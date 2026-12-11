# 第五阶段：Windows 安装、版本与升级核验

日期：2026-12-11。实施目录：`frameworkRepo`。本轮交付 Windows x64 stable 版本 2.0.1，构建标识 `kcc9o7wm0n08`。Agent 保持关闭。

## 代码调整

- 发行版本统一从 `appProduct.version` 读取，默认 2.0.1；保留构建时 `appVersion` 覆盖能力。
- 安装器、启动器、协议启动器、更新助手、窗口与退出提示统一显示 myDream。保留原有许可证与版权说明，以及 SDK 内部文件名。
- 本地版默认使用本项目 GitHub Release 更新源；明确配置的自定义源可用于自托管发布。关于页面与后端使用相同选择逻辑，不再提供上游官方源。
- Windows 更新检查读取 SDK 已生成的 checksum 清单，验证构建标识、SHA-256 格式与 TAR 大小；下载解压后将实际 TAR 的 SHA-256 和大小与发布清单比较，再发布准备完成状态。该校验用于发现内容损坏或清单不一致，不替代发行签名。
- 更新失败后的下载入口指向当前项目 GitHub，不再引导本地版用户前往上游网站。

## 本地产物

交付目录：`build/desktop/releases/2.0.1/`，由 Git 忽略，不包含用户画布与运行数据。

| 文件 | 用途 | 大小（字节） |
| --- | --- | ---: |
| `myDream-2.0.1-Setup.exe` | 实际 NSIS 安装包 | 605407208 |
| `stable-win-x64-myDream.tar.zst` | 完整更新归档 | 671434221 |
| `stable-win-x64-update.json` | 版本与构建清单 | 198 |
| `stable-win-x64-checksum.json` | 未压缩 TAR 校验清单 | 122 |
| `releaseInfo.json` | 上述文件的大小及 SHA-256 | 以文件为准 |

安装包 SHA-256：`776436ce93b151f65add6ea1156fc5f47baea7f6b499536485053d6cb2802f58`。

未压缩 TAR：971238912 字节，SHA-256 为 `ee2b07ab0e099f5ec89210c261e8d28ecb74786bede97dc6f116ac95ceb1f5c4`。该值与压缩包本身的 SHA-256 不同。

产品标识为 `local.myDream.desktop`，协议为 `mydream://`。安装包文件版本、注册表卸载版本、运行时版本和关于页面均为 2.0.1。

## 实际验证结果

全部操作使用隔离目录，不迁移或改写原项目的生产数据；没有触发付费生成。

| 核验项 | 实际结果 |
| --- | --- |
| 编译与构建 | 桌面、网页、服务端既有类型检查通过；2.0.0 基线、2.0.1 完整桌面构建和 NSIS 打包通过 |
| 首次安装与启动 | 实际安装器退出码 0，安装后的原生窗口启动正常，通用样音初始化 452 条 |
| 安装元数据 | EXE 产品信息、HKCU 卸载条目和协议注册均对应 myDream 2.0.1 与隔离安装目录 |
| 运行中覆盖安装 | 应用运行时安装器退出码 2，拒绝覆盖，已安装版本保持不变 |
| 真实完整更新 | 2.0.0 检测到 2.0.1，下载真实完整归档并校验，原生退出确认后自动替换并重启到 2.0.1 |
| 失败恢复 | 手动占用实际暂存程序文件，制造目录替换失败；更新助手恢复原应用并重启到 2.0.0，随后释放占用再更新成功 |
| 降级保护 | 2.0.1 面对 2.0.0 清单拒绝降级 |
| 清单不一致 | 当前更新清单搭配另一构建的 checksum 清单时拒绝更新；恢复匹配清单后错误清除 |
| 更新后用户数据 | 本地用户 ID、头像、昵称一致；隔离项目 4 个文件的哈希全部一致，452 条样音仍在 |
| 默认卸载与重装 | 真实卸载器退出码 0，程序目录移除而数据保留；同路径重新安装退出码 0，用户资料、最近项目和样音恢复，项目文件哈希一致 |
| 版本页面 | 实际安装窗口显示 myDream v2.0.1、stable、构建标识 `kcc9o7wm0n08`、本项目 GitHub 链接 |
| Agent 边界 | Agent 和 MCP 服务接口实际请求返回 404；未启用 Agent |

更新使用现有 `apps/updateServer/src/app.ts` 提供本机真实发布文件，监听 `127.0.0.1:56341`，未创建模拟更新器或测试模块。2.0.0 基线是本轮同一实现以旧版本号构建的受控基线，不代表第四阶段历史二进制的所有升级路径均已验证。缺少旧版本缓存时回退完整下载的路径已走通，本轮没有制作或验证增量补丁。

原生更新事务：成功 `b0164b012032472cb4d208eb0cf8576d`；失败回退 `bdda4430096c485eb11ccc71b23639e9`。失败记录明确包含“已恢复旧版本”。证据保存在忽略目录 `.tmp/desktopPhaseFiveEvidence/`，其中包含隔离用户资料，不能随源码发布。

最初从受限命令环境启动的实例无法交接原生更新助手；改为普通桌面入口启动同一隔离程序后，退出确认、助手接管、失败恢复和自动重启均成功。没有修改系统安全策略。

## 复现与后续发布边界

使用现有构建入口：

```powershell
bun run --cwd apps/desktop typecheck
bun run --cwd apps/web typecheck
bun run --cwd apps/server typecheck
bun run build:desktop
$env:NSIS_PATH = "<本机 makensis.exe 的绝对路径>"
bun apps/desktop/scripts/packageWindows.ts
```

本轮使用便携 NSIS 3.11；下载包 SHA-256 对照 [SourceForge 发布文件元数据](https://sourceforge.net/projects/nsis/files/NSIS%203/3.11/nsis-3.11.zip/) 验证。安装使用项目锁定的 Bun 1.4.5 缓存，缓存文件 SHA-256 已校验；本机已有 WebView2。未覆盖全新 Windows 缺少运行时的首次联网下载场景。

真实安装核验位于 `.tmp/desktopPhaseFiveInstall/`，更新核验位于 `.tmp/desktopPhaseFiveUpgrade/`；当前打开的是隔离安装版窗口。只读核验和构建沿用现有命令，未新增测试、mock、fixture 或检查脚本。

当前包未签名（Authenticode 状态 NotSigned），未上传 GitHub Release，也未推送远端；默认 GitHub 更新源需要后续发布上述同版本完整文件后才能分发本次版本。没有验证 SmartScreen 信誉、全新系统、其他 CPU 架构、macOS 或 Linux 安装流程。本轮不包含 Agent 开发。
