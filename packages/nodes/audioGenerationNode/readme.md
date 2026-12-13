# 音频生成节点

根据提示词、文本及可选的参考图片或音频生成音频。模型列表来自媒体模型设置，仅显示音频模型。

## 使用方法

1. 选中节点，选择音频模型并输入文本或音频效果描述。
2. 按需连接参考节点。文本数量不限；图片和音频互斥，合计最多连接一个。
3. 打开生成设置，选择中文或英文、采样率及输出格式；具体支持范围由供应商校验。
4. 点击生成后，音频卡片显示“生成中…”。只有任务返回明确进度时才显示百分比。点击状态旁的“取消”可停止等待，已提交的云端任务可能继续运行。失败或取消会保留已有输出。
5. 生成后可播放、下载、剪辑音频、调整播放速度或替换音频，与普通音频节点使用相同操作。

工具栏“补静音”与普通音频节点共用自动补齐设置，默认开启并补至 2 秒，可设置 0.1–600 秒或关闭；设置在当前浏览器保存并实时同步到所有音频节点。只在末尾补静音，不截短或拉伸已有声音。新生成任务会保存提交时的目标，断线恢复也沿用原目标；已存在的任务和音频不追溯修改，可点击“将当前音频补至 … 秒”主动应用，原文件保留。常规 PCM WAV 生成结果直接补零采样，其余封装格式需要 FFmpeg，补齐后为 WAV；裸 PCM 生成请改选 WAV 输出。补静音属于本地后处理，不触发额外模型生成。

参考音频缩略块支持悬浮试听：鼠标移入后显示临时播放器，点击播放，可调进度和音量；移出缩略块及浮窗后关闭并停止播放。键盘聚焦缩略块也可打开，Esc 关闭。试听不会发起生成或修改引用。

Drama3 在同一提示词面板中分别编辑音色设定、演绎提示词与台词：音色设计显示三项及“试音台词”；参考音色合成显示音色引用、演绎提示词和“台词内容”。已有 `other.voiceDescription`、`other.direction` 与 `prompt` 直接沿用，不拼接成朗读内容。参数弹层保留技术参数和参考音频转写，避免重复显示音色、演绎字段。

参考音频转写可留空：本项目 Drama3 生成的原始音频，会按文件对应的成功任务自动读取生成时的台词，并校验音频文件哈希；不会读取源节点后来修改的提示词。手动填写转写时优先使用手动内容。导入、替换、剪辑或其他缺少可核对生成记录的音频，仍需填写准确转写；自动带入原台词不代表已经完成漏读或添词的听审。

“插入演绎标签”可在台词光标处插入局部低声、强调、快慢，以及笑声、叹气、停顿。成对标签插入后光标位于标签内部，继续填写要控制的词句。标签是模型演绎引导，不承诺精确时长或绝对一致的表演效果；正式对白应复用已确认的参考音色。

生成的音频与普通音频节点共用“更多”菜单。例如，在“更多 → 音频剪辑 → 拆分音频”中可在波形上设置切点，每段生成一个 WAV 节点。在“更多 → 人声与字幕 → 语音转字幕”中可选择对白语言并生成字幕。处理时需启用音频节点插件。裸 PCM 需先填写采样率、声道数和采样格式。

<details>
<summary>demucs-web 频谱处理组件许可</summary>

MIT License

Copyright (c) 2024

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

</details>
