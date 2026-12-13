import { computed, h, inject, nextTick, onScopeDispose, ref, render } from "vue";
import { useNode, useVueFlow, type Node } from "@vue-flow/core";
import { IconMusic } from "@tabler/icons-vue";
import { isTypeCompatible, validateConnection, type NodeData } from "@toonflow/nodes-scaffold/connection";
import { useNodePersistence } from "@toonflow/nodes-scaffold/nodeDocument";
import { uploadNodeFile, useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import { getMediaMimeType } from "./mediaTypes";
import { useNodeEvent } from "@toonflow/nodes-scaffold/nodeEvent";
import { isNodeOutput, type NodeInputValue, type NodeMediaValue } from "@toonflow/nodes-scaffold/values";
import type { MentionItem } from "x-sender";

export type ReferenceMention = MentionItem & { value: string; label?: string; dataType?: string; previewable?: boolean };
export type MaterialMention = {
  id: string;
  name: string;
  dataType: "IMAGE" | "VIDEO" | "AUDIO" | "STRING";
  source: string;
  sourceHandle: string;
  disabled: boolean;
  media?: NodeMediaValue;
};

const audioIconElement = document.createElement("div");
render(h(IconMusic, { color: "#409eff" }), audioIconElement);
const audioAvatar = `data:image/svg+xml,${encodeURIComponent(audioIconElement.innerHTML)}`;
render(null, audioIconElement);

export function useNodeReferences(handleId = "in") {
  const { id, node } = useNode<NodeData & { referenceOrder?: Record<string, string[]> }>();
  const flow = useVueFlow();
  const { findNode, removeEdges } = flow;
  const selectNodeAsset = inject<((targetId: string, targetHandleId: string) => Promise<{ source: string; sourceHandle: string } | undefined>) | undefined>("selectNodeAsset", undefined);
  const selectNodeVoice = inject<typeof selectNodeAsset>("selectNodeVoice", undefined);
  let disposed = false;
  onScopeDispose(() => { disposed = true; });
  const inputValues = ref<NodeInputValue[]>([]);
  const previews = ref(new Map<string, string>());
  const refList = computed({
    get() {
      const order = new Map(node.data.referenceOrder?.[handleId]?.map((key, index) => [key, index]));
      return [...inputValues.value].sort((a, b) => (order.get(referenceKey(a)) ?? order.size) - (order.get(referenceKey(b)) ?? order.size));
    },
    set(values: NodeInputValue[]) {
      node.data.referenceOrder = { ...node.data.referenceOrder, [handleId]: values.map(referenceKey) };
    },
  });
  const referenceMentions = computed<ReferenceMention[]>(() => refList.value.flatMap((item, index) =>
    typeof item.dataType === "string" && ["IMAGE", "VIDEO", "AUDIO", "STRING", "FILE"].includes(item.dataType)
      ? [{
          id: referenceKey(item),
          label: findNode<NodeData>(item.source)?.data.label?.trim() || item.source,
          dataType: item.dataType,
          name: item.dataType === "AUDIO"
            ? `参考 ${index + 1}：${findNode<NodeData>(item.source)?.data.label?.trim() || item.value?.url.split(/[\\/]/).pop() || "音频"}`
            : `参考 ${index + 1}`,
          value: `{{ref ${index + 1}}}`,
          avatar: item.dataType === "AUDIO" ? audioAvatar : previews.value.get(referenceKey(item)) || undefined,
          previewable: item.dataType === "IMAGE" || item.dataType === "VIDEO",
        }]
      : []
  ));
  const materialMentions = computed<MaterialMention[]>(() => {
    const connected = new Set(flow.getEdges.value.filter(edge => edge.target === id && edge.targetHandle === handleId).map(edge => edge.source));
    const targetHandle = node.data.handles?.find(handle => handle.type === "target" && handle.id === handleId);
    return flow.getNodes.value.flatMap(sourceNode => {
      if (sourceNode.id === id || connected.has(sourceNode.id)) return [];
      const data = sourceNode.data as NodeData;
      return (data.handles ?? []).flatMap<MaterialMention>(handle => {
        if (handle.type !== "source") return [];
        const output = data.outputs?.[handle.id];
        const valid = isNodeOutput(output) && isTypeCompatible(output.dataType, handle.dataType);
        const dataType = valid ? output.dataType : (Array.isArray(handle.dataType) ? handle.dataType : handle.dataType.split(","))
          .map(type => type.trim()).find(type => ["IMAGE", "VIDEO", "AUDIO", "STRING"].includes(type));
        if (dataType !== "IMAGE" && dataType !== "VIDEO" && dataType !== "AUDIO" && dataType !== "STRING") return [];
        const connection = { source: sourceNode.id, sourceHandle: handle.id, target: id, targetHandle: handleId };
        return [{
          id: referenceKey(connection),
          name: data.label?.trim() || sourceNode.id,
          dataType,
          source: sourceNode.id,
          sourceHandle: handle.id,
          disabled: !valid || (output.dataType === "STRING" && !output.value.trim()) || !flow.nodesConnectable.value
            || !targetHandle || !isTypeCompatible(output.dataType, targetHandle.dataType)
            || sourceNode.connectable === false || node.connectable === false
            || !validateConnection(connection, { sourceNode, targetNode: node, nodes: flow.getNodes.value, edges: flow.getEdges.value }),
          media: valid && (output.dataType === "IMAGE" || output.dataType === "VIDEO" || output.dataType === "AUDIO") ? output.value : undefined,
        }];
      });
    });
  });

  async function selectMaterialReference(referenceId: string) {
    if (disposed || findNode(id) !== node) return;
    const current = materialMentions.value.find(item => item.id === referenceId);
    if (!current || current.disabled) return;
    flow.addEdges({ id: crypto.randomUUID(), source: current.source, sourceHandle: current.sourceHandle, target: id, targetHandle: handleId });
    await nextTick();
    if (!disposed) return referenceMentions.value.find(item => item.id === referenceId);
  }

  async function selectAssetReference() {
    if (disposed || findNode(id) !== node) return;
    if (!selectNodeAsset) throw new Error("当前画布未提供全局素材库选择能力");
    const source = await selectNodeAsset(id, handleId);
    await nextTick();
    if (!disposed && source) return referenceMentions.value.find(item => item.id === referenceKey(source));
  }
  async function selectVoiceReference() {
    if (disposed || findNode(id) !== node || !selectNodeVoice) return;
    const source = await selectNodeVoice(id, handleId);
    await nextTick();
    if (!disposed && source) return referenceMentions.value.find(item => item.id === referenceKey(source));
  }

  useNodeEvent().on(`input:${handleId}`, (values) => {
    inputValues.value = values;
    const ids = new Set(values.filter(item => item.dataType === "IMAGE" || item.dataType === "VIDEO").map(referenceKey));
    for (const key of previews.value.keys()) {
      if (!ids.has(key)) previews.value.delete(key);
    }
  });

  function setReferencePreview(item: NodeInputValue, url: string) {
    previews.value.set(referenceKey(item), url);
  }

  function removeReference(item: NodeInputValue) {
    removeEdges(edges => edges.filter(edge =>
      edge.target === id && edge.targetHandle === handleId && edge.source === item.source && edge.sourceHandle === item.sourceHandle
    ));
  }

  return { refList, referenceMentions, materialMentions, selectMaterialReference, selectAssetReference, selectVoiceReference, voiceLibraryAvailable: !!selectNodeVoice, setReferencePreview, removeReference };
}

// 上传和粘贴共用素材节点与连线，不改写当前生成节点的提示词或输出。
export function useReferenceUpload(target: "image" | "video", locked: () => boolean) {
  const { id, node } = useNode<NodeData>();
  const flow = useVueFlow();
  const persistence = useNodePersistence();
  const { getWorkspaceFiles } = useNodeFiles();
  const batch = inject<((action: () => Promise<void>) => Promise<void>) | undefined>("batchCanvasHistory", undefined);
  const uploadingReference = ref(false);
  let disposed = false;
  onScopeDispose(() => { disposed = true; });

  async function addReferences(files: File[], validate?: () => void) {
    if (disposed || !files.length) return;
    if (uploadingReference.value || locked()) throw new Error("节点正在处理，请稍后再添加参考素材");
    const context = persistence?.();
    if (!context) throw new Error("当前节点没有工作区上下文");
    const current = () => {
      const active = persistence?.();
      return !disposed && flow.findNode(id) === node && active?.directory === context.directory && active.canvasPath === context.canvasPath;
    };
    const items = files.map(file => {
      const mimeType = getMediaMimeType(file);
      const kind = mimeType.split("/")[0];
      if (kind !== "image" && (target === "image" || (kind !== "audio" && kind !== "video"))) throw new Error(target === "image" ? "请选择图片文件" : "请选择图片、视频或音频文件");
      if (!file.size || file.size > 100 * 1024 * 1024) throw new Error("参考素材不能为空且不能超过 100 MB");
      const type = `remote-${kind}Node`;
      if (!flow.nodeTypes?.value?.[type]) throw new Error("请先安装并启用对应的素材节点");
      return { file, kind, type, mimeType, source: crypto.randomUUID() };
    });
    validate?.();
    uploadingReference.value = true;
    try {
      const workspace = getWorkspaceFiles();
      const nodes: Node[] = [];
      const x = node.computedPosition.x - 320;
      let y = node.computedPosition.y;
      const neighbours = [...flow.getNodes.value].sort((a, b) => a.computedPosition.y - b.computedPosition.y);
      for (const { file, kind, type, mimeType, source } of items) {
        if (!current()) throw new Error("原画布已关闭，请重新添加参考素材");
        const url = await uploadNodeFile(workspace, source, file);
        // 固定新参考卡的初始宽度，横图按原比例显示，避免盖住输入节点。
        for (const other of neighbours) {
          const pos = other.computedPosition;
          const bottom = pos.y + (other.dimensions.height || 260);
          if (pos.x < x + 260 && pos.x + (other.dimensions.width || 220) > x - 20 && pos.y < y + 280 && bottom > y - 20) y = bottom + 40;
        }
        nodes.push({ id: source, type, position: { x, y }, style: { width: "220px" },
          data: { label: file.name, outputs: { [kind]: { dataType: kind.toUpperCase(), value: { url, mimeType } } } } });
        y += 300;
      }
      if (!current()) throw new Error("原画布已关闭，请重新添加参考素材");
      validate?.();
      const connect = async () => {
        flow.addNodes(nodes);
        flow.addEdges(items.map(({ source, kind }) => ({ id: crypto.randomUUID(), source, sourceHandle: kind, target: id, targetHandle: "in" })));
        await nextTick();
      };
      await (batch ? batch(connect) : connect());
    } finally {
      uploadingReference.value = false;
    }
  }
  return { uploadingReference, addReferences };
}

function referenceKey(item: { source: string; sourceHandle: string }) {
  return encodeURIComponent(JSON.stringify([item.source, item.sourceHandle]));
}
