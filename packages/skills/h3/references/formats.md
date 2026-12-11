# 格式与模式

本文件整理用户提供的 H3 提示词资料，并与 MiniMax 官方基础模式、全参考指南核对。它约束写稿结构，不代表引擎是严格的字段解析器。素材如何绑定见 [宿主适配](toonflow.md)，声音和动作写法见 [约束](constraints.md)。

## 基础模式：T2VA / I2VA / L2VA / FL2VA

字段按以下顺序出现；英文执行稿的叙述写英文，台词、歌词、画内文字保留原语言：

```text
integrated_multimodal_description: [Shot 1] {起始构图、人物与道具状态、动作发展、摄影、同步声}

overall_soundscape: {贯穿全片的环境声、物理声与明确需要的非语言人声}

non_diegetic_music: {仅观众可听见的配乐；无需配乐时 N/A}
```

花括号内容是说明，交稿时替换成具体描述。T2VA 直接从三个字段开始；其余模式先写对应的对齐行，再空一行写字段。

**I2VA，仅首帧：**

```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.
```

**FL2VA，首尾帧：**

```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the S.SS-second mark of the target video.
```

**L2VA，仅尾帧：**

```text
How the reference pictures align with the target video — <Picture 1> (from [Shot N]) aligns with the S.SS-second mark of the target video.
```

`N` 替换成实际最后一个镜头的序号，`S.SS` 替换成实际生效时长、保留两位小数。一镜到底的首尾帧例子应为两处 `Shot 1`；只有尾帧时图号仍从 1 开始。不要用输入文件名猜编号。

- 首帧任务从图中真实姿态向后发展；尾帧任务建立合理的前置状态并在结尾收敛到尾图；双帧任务描述中间的可见变化，不只是把两张图各描述一次。
- 保留关键帧已有构图、角色、服装、道具与风格，除非用户明确要求改变。不要为套模板添加镜头切换。
- 一镜到底也写 `[Shot 1]`，它后面不加切点时间。镜内动作可按时间区间写在散文中，不能把每个动作阶段标成新镜头。
- 确实切镜才写 `[Shot 2] At 00:03.500, ...` 一类标记；后续镜号连续、切点递增且小于总时长。

## 全能参考：Ref2VA

六个字段按以下顺序组织，不能只交一张素材职责表而缺少完整时间线：

```text
subject_definitions:
{需要独立跟踪的参考内容、来源与用途，每项一行}

summary:
{实际任务类型前缀 + 目标视频与参考关系}

retention_analysis:
{每个已定义参考在什么位置出现、保留什么、改变什么}

detailed_description:
{简要风格与构图说明，然后 [Shot 1] 的完整视听行动线}

overall_soundscape:
{环境声与物理声；仅完整静音时 N/A}

non_diegetic_music:
{配乐描述或 N/A}
```

| 标记 | 用途与边界 |
|---|---|
| `<Subject N>` | 从真实素材提取的人、物、场景、动作等内容单元；不是输入文件序号 |
| `<Picture N>` | 具体帧、构图或分镜锚点；只提供角色外观时可在 Subject 定义里注明图片来源 |
| `<Video N>` | 原视频编辑、延续或整段时序结构的来源 |
| `<Audio N>` | 实际使用的音频信号或音色、节奏参考；有声视频不自动意味着使用其音轨 |

同一张图可提供多个 Subject，同一 Subject 可来自多个素材。只有一个三人合照时，不能声称已经输入三张独立角色图。每类标记独立编号，所有字段内含义一致。

任务前缀按用途选，可用 ` + ` 组合：

| 用途 | 前缀 |
|---|---|
| 外观、动作、风格等参考 | `[reference generation]` |
| 对具体关键帧补全 | `[keyframe completion]` |
| 实际修改已有视频 | `[video editing]` |
| 实际续接已有视频 | `[video continuation]` |
| 复用原音频信号 | `[audio reuse]` |
| 仅借鉴音色、节奏等 | `[audio reference]` |

不要仅因有视频输入就写 video editing，或因有音频输入就写 audio reuse。

视觉保留关系：`fully_preserved`、`partially_preserved`、`attribute_transfer`、`weak_reference`。音频关系：`fully_copy`、`partially_copy`、`reference`、`weak_reference`。先定义参考承担什么职责，再评价该职责的保留程度；新添的剧情动作不自动算人物身份丢失。复制后又增减音层或只截取一部分，应使用 `partially_copy`；音色相似不等于原音频原样复制。

## 两类模式共用的声音语法

- 只有实际发声的人物或画外人声分配 `(S1)`、`(S2)` 等稳定说话人编号；沉默角色不需要编号。
- 对白或歌词使用 `<d>[Chinese]用户授权原文</d>`；身份、动作、音色和语气写在标签外。中文只是语言例子，按原文选择语言标签。不要把说明、反例或自查内容放进去。
- 画外旁白用 `says in an off-screen voiceover`，并说明对应可见角色嘴部保持非说话状态；参考图已有张口时按约束文件处理过渡。
- 同一句话跨切镜时才使用 `<scenetrans>` 并说明声音连续。用户要求截断话语时才用 `<cutoff>`；不能靠截断掩盖台词超时。
- 可见文字用英文双引号包裹，里面保留原文。不要因模板示例而添加字幕或标语。
- `overall_soundscape` 用简短段落说明真实需要的环境与动作声。无对白但有风声不是 `N/A`；彻底静音才用 `N/A`。画内音乐随事件写进主时间线；`non_diegetic_music: N/A` 只代表没有画外配乐。
