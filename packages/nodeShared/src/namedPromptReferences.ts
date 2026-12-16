// 名称只用于粘贴时定位；插入后仍使用节点、端口的稳定 ID 保存引用。
export function findNamedPromptReferences(text: string, references: readonly { id: string; name: string }[], includeUnknown = false) {
  if (!text.includes("@")) return [];
  const names = new Map<string, Set<string>>();
  for (const reference of references) {
    const name = reference.name.trim();
    if (!name) continue;
    if (!names.has(name)) names.set(name, new Set());
    names.get(name)!.add(reference.id);
  }
  const alternatives = [...names.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // 仅粘贴时识别没有候选项的裸名称，避免用户刚键入 @ 时就报错。
  if (includeUnknown) alternatives.push("[\\p{L}\\p{N}_-]+(?:\\.[\\p{L}\\p{N}_-]+)*");
  const boundary = "(?=$|[\\s，。．（）【】《》「」『』｜|！？；：、,!?;:()[\\]{}<>“”‘’\"']|\\.(?![\\p{L}\\p{N}_]))";
  const pattern = new RegExp(`@(?:时长\\((?<duration>[^)\\r\\n]*)\\)|首帧\\(\\s*(?:"(?<first>[^"\\r\\n]+)"|“(?<firstChinese>[^”\\r\\n]+)”)\\s*\\)|"(?<quoted>[^"\\r\\n]+)"|“(?<quotedChinese>[^”\\r\\n]+)”${alternatives.length ? `|(?<bare>${alternatives.join("|")})${boundary}` : ""})`, "gu");
  return [...text.matchAll(pattern)].flatMap(match => {
    // 邮箱、网址和路径中的 @ 保持普通文字。
    if (match.index && /[a-z\d_@./\\-]/i.test(text[match.index - 1]!)) return [];
    const groups = match.groups!;
    const first = groups.first ?? groups.firstChinese;
    const duration = groups.duration;
    const name = duration ?? first ?? groups.quoted ?? groups.quotedChinese ?? groups.bare!;
    const seconds = duration === undefined ? undefined : Number(duration.trim().match(/^(\d+(?:\.\d+)?)\s*(?:秒|s)?$/i)?.[1] ?? NaN);
    return [{ start: match.index, end: match.index + match[0].length, name, bare: groups.bare !== undefined,
      role: duration !== undefined ? "duration" as const : first === undefined ? undefined : "first" as const,
      seconds, ids: duration === undefined ? [...names.get(name) ?? []] : [] }];
  });
}
