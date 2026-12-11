# Seedance 规则入口

Seedance 视频提示词规则统一到独立技能 **seedance（Seedance 提示词编写与检查）**。本文件保留已有链接，不再维护另一套 13 块、硬性运镜或通用容量规则。

## 加载方式

查询视频节点 getConfig，按真实 providerId/modelId 确定当前型号。返回 promptRules 时，通过技能目录查找并读取其中 skill 的 SKILL.md，再读同技能内 path 指向的专用文件。没有元数据时，先读 seedance 的型号表，根据实际型号证据匹配；不能只凭“Fast”“最新”等模糊名称猜测。

有 skillOperator 时先 list，再按返回的 name/scope read；没有时从 available_skills 的真实 location 读取。不要把源码路径当安装路径，不用 ../ 跨越技能目录。关闭读取或缺少技能时明确说明，不能假称已按新规则检查。

## 四种专用规则

- 2.0：seedance 内的 references/seedance20.md。
- 2.0 Fast：references/seedance20Fast.md，按 Fast 自己的能力，不继承普通版高分辨率。
- 2.5：references/seedance25.md，使用本版本的时间、声音和素材约定。
- 2.5 Flash：references/seedance25Flash.md，继承 2.5 写法并执行 Flash 自己的输入与规格限制。

以上路径均相对于 seedance 技能根目录；先切换到该技能读取，不是 workflow 内的相对路径。Mini/Lite 或其他版本不自动套用。实际参数始终以当前入口返回为准。

## 写稿与交付

共用的素材职责、参考与严格首尾帧、动作起中末、固定摄影、对白口型和返修原则见 seedance 的 references/common.md；真实绑定与执行边界见 references/toonflow.md。普通单镜头可独立处理，不强制整集分镜、固定块数、每秒环境配额、每镜不同运镜或英文台词。

默认对话中给中文审阅稿，明确要求后才写入；生成另按宿主现有授权流程。只报告真正完成的文字、绑定和视听检查，不能把格式校验当成成片验收。
