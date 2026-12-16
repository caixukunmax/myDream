# myDream 桌面资源包

## 使用

在「设置 → 资源管理」中按组下载或全部下载，也可以关闭按需下载。声音库和提示词库的文本、色卡缩略图及生成渠道随应用提供。高清色卡、样音、用光手册和提示词预览视频首次使用时获取。

断网电脑可以选择两种方式。

- 新装时使用 Windows x64 离线安装程序。它带有 Bun 和完整资源包。系统需已有可用的 Microsoft Edge WebView2 运行时。离线包位于安装目录，应用按需提取资源到缓存。
- 已安装同版本时，复制资源管理中所示的 `.pack` 文件，在「导入离线包」中选择它，无需解压。已校验的文件可在中断后继续复用。

清理缓存只移除当前资源清单对应的缓存文件。安装目录的离线包、旧版用户资产目录中的样音及项目素材会保留。手动导入的源文件不会复制到安装目录，清理前请保留原包。模型生成仍依赖所选渠道。

## Windows 构建

沿用桌面构建要求，先准备小云雀和 LibTV 等随包组件。使用已配置的 NSIS，在仓库根目录执行以下 PowerShell 命令。

```powershell
$env:MYDREAM_BUNDLE_LIBTV = '1'
bun run build:desktop
$env:MYDREAM_OFFLINE = '0'
bun apps/desktop/scripts/packageWindows.ts
$env:MYDREAM_OFFLINE = '1'
bun apps/desktop/scripts/packageWindows.ts
Remove-Item Env:MYDREAM_OFFLINE
```

构建脚本保留独立网页的完整静态资源，另在 `build/desktop/lean` 创建桌面资源目录。安装程序和更新文件在 `build/desktop/artifacts`，资源包在 `build/desktop/resourcePacks`。使用 `build/desktop/lean/libraries/resources.json` 的 `name` 字段确认本次资源包。

发布时将该文件按原名与应用一起上传到同一版本的 GitHub Release。应用优先请求本版本，失败时可重试最新版本的同名资源。发布前必须确认下载源支持 HTTP Range，并抽查带 Range 的请求返回 206。不同版本只有清单匹配时才可复用同一资源包。

资源包按固定顺序拼接独立的 Zstandard 压缩帧。清单随应用分发，记录每个文件的位置、长度和压缩前后的 SHA-256。导入时只信任应用内的清单，外部文件不能指定写入路径。缓存位于数据目录的 `resourceCache`，按内容哈希复用。
