import { artifactSchema, blankShot, type Artifact, type MediaReference } from "./artifact";

export type ReferenceAction =
  | { type: "append"; shotId: string | null; references: MediaReference[]; adoptFirst?: boolean }
  | { type: "remove"; shotId: string; referenceId: string }
  | { type: "primary"; shotId: string; referenceId: string }
  | { type: "reorder"; shotId: string; referenceId: string; beforeId: string | null }
  | { type: "move"; shotId: string; referenceId: string; targetId: string; beforeId?: string | null }
  | { type: "create"; shotId: string; referenceId: string; number: string; title: string; duration: number; prompt: string; afterId: string | null; keepSource: boolean };
export type ReferenceUndo = { label: string; before: Artifact; after: Artifact };
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

export function suggestShotNumber(artifact: Artifact, sourceNumber: string) {
  const root = sourceNumber.split("-")[0]!.slice(0, 40);
  let index = Number(sourceNumber.match(/-(\d+)$/)?.[1] || 0) + 1;
  const numbers = new Set(artifact.shots.map(shot => shot.number.trim().toLocaleLowerCase()));
  while (numbers.has(`${root}-${index}`.toLocaleLowerCase())) index++;
  return `${root}-${index}`;
}

export function applyReferenceAction(current: Artifact, action: ReferenceAction) {
  const after = structuredClone(current);
  let focusId: string | undefined;
  let label = "";
  if (action.type === "append") {
    const shot = action.shotId ? after.shots.find(item => item.id === action.shotId) : undefined;
    if (action.shotId && !shot) throw new Error("目标镜头已变化，请重新选择");
    const list = shot ? shot.references : after.media;
    const added = action.references.filter(reference => !list.some(item => item.path === reference.path && item.mimeType === reference.mimeType));
    if (!added.length) return { after: current, label: "参考图已在目标中", focusId };
    const wasEmpty = !list.length;
    list.push(...added);
    if (shot && wasEmpty && action.adoptFirst) shot.primaryRefId = added[0]!.id;
    label = `已添加${added.length}张参考图${shot ? `到 ${shot.number}` : ""}`;
  } else {
    const source = after.shots.find(shot => shot.id === action.shotId);
    const reference = source?.references.find(item => item.id === action.referenceId);
    if (!source || !reference) throw new Error("来源参考图已变化，请重新选择");
    const detach = () => {
      source.references = source.references.filter(item => item.id !== reference.id);
      if (source.primaryRefId === reference.id) source.primaryRefId = null;
    };
    if (action.type === "primary") {
      source.primaryRefId = reference.id; label = `已设置 ${source.number} 主图`;
    } else if (action.type === "remove") {
      detach(); label = `已从 ${source.number} 删除参考图`;
    } else if (action.type === "reorder") {
      if (action.beforeId === reference.id) return { after: current, label: "顺序未变", focusId };
      if (action.beforeId && !source.references.some(item => item.id === action.beforeId)) throw new Error("排序目标已变化");
      source.references = source.references.filter(item => item.id !== reference.id);
      const index = action.beforeId ? source.references.findIndex(item => item.id === action.beforeId) : source.references.length;
      source.references.splice(index, 0, reference); label = `已调整 ${source.number} 参考图顺序`;
    } else if (action.type === "move") {
      const target = after.shots.find(shot => shot.id === action.targetId);
      if (!target || target === source) throw new Error("请选择其他镜头");
      if (action.beforeId && !target.references.some(item => item.id === action.beforeId)) throw new Error("目标参考图已变化");
      const existing = target.references.find(item => item.path === reference.path && item.mimeType === reference.mimeType);
      if (!existing) {
        if (target.references.some(item => item.id === reference.id)) throw new Error("目标存在冲突的参考图ID");
        const index = action.beforeId ? target.references.findIndex(item => item.id === action.beforeId) : target.references.length;
        target.references.splice(index, 0, reference);
      } else if (existing.label !== reference.label && !after.media.some(item => item.label === reference.label && item.path === reference.path)) {
        after.media.push({ ...reference, id: crypto.randomUUID() });
      }
      detach(); label = `已从 ${source.number} 移动到 ${target.number}`;
    } else {
      const number = action.number.trim();
      if (!number) throw new Error("请填写镜号");
      if (after.shots.some(shot => shot.number.trim().toLocaleLowerCase() === number.toLocaleLowerCase())) throw new Error("镜号已存在，请使用其他镜号");
      const position = action.afterId === null ? -1 : after.shots.findIndex(shot => shot.id === action.afterId);
      if (action.afterId !== null && position < 0) throw new Error("插入位置已变化");
      const shot = { ...blankShot(number), title: action.title.trim(), duration: action.duration, prompt: action.prompt, references: [{ ...reference, id: action.keepSource ? crypto.randomUUID() : reference.id }] };
      shot.primaryRefId = shot.references[0]!.id;
      after.shots.splice(position + 1, 0, shot);
      if (!action.keepSource) detach();
      focusId = shot.id; label = `已创建 ${shot.number}${action.keepSource ? "，原镜保留参考图" : "并移入参考图"}`;
    }
  }
  artifactSchema.parse(after);
  return { after: same(current, after) ? current : after, label, focusId };
}

export function undoReferenceAction(current: Artifact, undo: ReferenceUndo) {
  const value = structuredClone(current);
  for (const previous of undo.before.shots) {
    const expected = undo.after.shots.find(shot => shot.id === previous.id);
    const actual = value.shots.find(shot => shot.id === previous.id);
    if (!expected) throw new Error("撤销记录不完整");
    for (const key of ["references", "primaryRefId"] as const) {
      if (same(previous[key], expected[key])) continue;
      if (!actual || !same(actual[key], expected[key])) throw new Error("相关参考图已有后续修改，无法直接撤销");
      if (key === "references") actual.references = structuredClone(previous.references);
      else actual.primaryRefId = previous.primaryRefId;
    }
  }
  const added = undo.after.shots.filter(shot => !undo.before.shots.some(previous => previous.id === shot.id));
  for (const shot of added) {
    if (!same(value.shots.find(item => item.id === shot.id), shot)) throw new Error("新建分镜已有后续修改，无法直接撤销");
    value.shots = value.shots.filter(item => item.id !== shot.id);
  }
  if (!same(undo.before.media, undo.after.media)) {
    if (!same(value.media, undo.after.media)) throw new Error("文档素材已有后续修改，无法直接撤销");
    value.media = structuredClone(undo.before.media);
  }
  return artifactSchema.parse(value);
}
