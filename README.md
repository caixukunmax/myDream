<p align="center">
  <img src="packages/assets/logo.iconset/icon_128x128.png" width="80" height="80" alt="myDream 纸飞机" />
</p>

<h1 align="center">myDream</h1>

<p align="center">在本地画布上创作分镜、图片、视频和声音。</p>

<p align="center">
  <strong>myDream 2.0.7 · Windows x64 · <a href="https://github.com/caixukunmax/myDream/releases/download/v2.0.7/myDream-2.0.7-Setup.exe">精简版（107 MB）</a> · <a href="https://github.com/caixukunmax/myDream/releases/download/v2.0.7/myDream-2.0.7-Offline.exe">离线版（732 MB）</a></strong> ·
  <a href="https://github.com/caixukunmax/myDream/releases/latest">版本说明与校验值</a>
</p>

<p align="center">
  <a href="#从一个镜头开始">开始创作</a> ·
  <a href="#从源码运行">从源码运行</a> ·
  <a href="docs/readme.md">项目文档</a>
</p>

myDream 是一款面向 Windows 的桌面创作工具。打开软件就能在本地建立项目，无需注册。你可以在同一张画布上写分镜、摆放参考图、生成视频，再给镜头配上旁白。多个项目和画布可以通过页签切换。

## 安装

已安装的用户可在「设置 → 关于」中检查更新。手动升级请先保存项目并退出 myDream，再选择一个安装包安装到原目录。本版未签名，可在发布页核对 SHA-256。

- **精简版**按需下载导演色卡原图、声音库样音、用光手册和提示词预览视频。安装过程可能需要联网获取运行组件。
- **离线版**包含完整资源，电脑上需已有可用的 Microsoft Edge WebView2 运行时。使用在线模型仍需联网。
- 已安装 2.0.7 的用户也可以下载[独立资源包（586 MB）](https://github.com/caixukunmax/myDream/releases/download/v2.0.7/myDreamResourcesc68bbfd6b77d2bc139e6.pack)，在「设置 → 资源管理 → 导入离线包」中选择该文件。已下载的 2.0.6 资源包可以继续使用。

## 从一个镜头开始

1. 在首页选择「新建画布创作」，为项目选一个本地文件夹。
2. 在画布空白处右键添加图片或视频节点。可以直接把图片粘贴到提示词框，也可以从素材库选取参考。
3. 打开「影视指导」选择风格、配色和构图。视频节点还可以设置节奏和相机。风格预览图只供浏览，应用风格不会自动把它设为首帧。
4. 在「设置 → 媒体模型」配置本地引擎、小云雀或 LibTV，再回到节点选择渠道和模型。使用云端模型时，提示词和所选素材会发给对应服务，生成可能消耗积分。

有任务运行时，关闭窗口可以选择最小化到托盘。重新启动后，软件会扫描未完成的任务，尝试取回已有结果。

## 素材与资料

| 入口 | 用途 |
| --- | --- |
| 资产库 | 整理当前项目的图片、视频和音频 |
| 素材库 | 跨项目复用本地素材，打开提示词库搜索和收藏提示词 |
| 素材广场 | 浏览角色、风格、配色和构图等创作参考 |
| 资料 | 查阅[电影用光手册](apps/web/public/handbooks/lightingHandbook.pdf)和[导演风格色卡](apps/web/public/directorStyles/) |

## 迁移项目

保存并关闭项目后，复制整个项目文件夹，在另一台电脑上选择「打开本地项目」。请保留文件夹里的子目录和隐藏文件。

账号、密钥和全局素材库由软件单独管理，换机后需要另外配置。仓库包含资料库和通用样音，个人画布、生成结果和登录信息不随源码分发。详见[仓库边界](docs/repositoryBoundary.md)。

## 从源码运行

在 Windows x64 上准备 Git、[Bun](https://bun.sh/) 1.4.5、Go 和 Visual Studio C++ 生成工具，然后在 PowerShell 中执行以下命令。首次准备桌面 SDK 和小云雀 CLI 需要联网。

```powershell
git clone https://github.com/caixukunmax/myDream.git
cd myDream
bun install --frozen-lockfile --ignore-scripts
bun run prepare:desktop
bun run prepare:xyq
bun run dev:desktop
```

开发环境首次导入[通用样音](resources/voiceLibrary/)时可执行 `bun run prepare:libraries`。已有声音库时请跳过这一步。

生成 Windows 安装包需要 NSIS。将 `NSIS_PATH` 指向本机的 `makensis.exe`，执行 `bun run package:desktop`，产物位于 `build/desktop/artifacts/`。

## 许可

代码沿用 [MIT 许可证](LICENSE)。图片、视频、提示词和样音按各自的来源与许可使用，详见[影视指导素材说明](apps/web/public/guidance/credits.txt)和[样音来源](resources/voiceLibrary/sourceNotice.md)。
