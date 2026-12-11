import { z } from "zod";
export type { CanvasToolCall, CanvasInfo, CanvasContext } from "@toonflow/tools-scaffold/runtime";

const additionalNodeToolNames = z.array(z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/, "名称需以小写字母开头，只能包含字母和数字，最多 64 个字符")).max(100, "每类最多追加 100 个工具名称").default([]);
export const nodeToolPermissionsSchema = z.strictObject({
  allowImage: z.boolean().default(true),
  allowVideo: z.boolean().default(true),
  allowAudio: z.boolean().default(true),
  imageToolNames: additionalNodeToolNames,
  videoToolNames: additionalNodeToolNames,
  audioToolNames: additionalNodeToolNames,
});
export type NodeToolPermissions = z.output<typeof nodeToolPermissionsSchema>;

export function isNodeToolAllowed(name: string, permissions: NodeToolPermissions) {
  const toolName = name.startsWith("node:") ? name.slice(5) : name;
  return (permissions.allowImage || (toolName !== "generateImage" && !permissions.imageToolNames.includes(toolName)))
    && (permissions.allowVideo || (toolName !== "generateVideo" && !permissions.videoToolNames.includes(toolName)))
    && (permissions.allowAudio || (toolName !== "generateAudio" && !permissions.audioToolNames.includes(toolName)));
}

const nodeId = z.string().min(1).max(256);
const position = z.strictObject({ x: z.number().finite(), y: z.number().finite() });
const canvasId = nodeId.optional().describe("目标画布的工作区相对路径，例如画布1.json。指定后操作该画布，不切换界面；省略时使用本轮绑定的画布。");
const cursor = z.string().min(1).max(4096).optional()
  .describe("首次查询请省略 cursor。续页时保持其他参数不变，将上一次返回的 nextCursor 原样传入 cursor。");
const nodeIds = z.array(nodeId).min(1).max(20);
export const projectTagSchema = z.strictObject({ id: z.string().min(1).max(128), name: z.string().trim().min(1).max(24), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) });
export type ProjectTag = z.infer<typeof projectTagSchema>;
export const projectTagsSchema = z.strictObject({ version: z.literal(1), tags: z.array(projectTagSchema).max(128) }).refine(value => new Set(value.tags.map(tag => tag.id)).size === value.tags.length && new Set(value.tags.map(tag => tag.name.toLocaleLowerCase())).size === value.tags.length, "标签 ID 或名称重复");
const tagIds = z.array(z.string().min(1).max(128)).max(32).refine(ids => new Set(ids).size === ids.length, "标签 ID 不能重复");

export const nodeReferenceSchema = z.strictObject({
  type: z.literal("toonflow.nodeRef"), version: z.literal(1),
  directory: z.string().min(1).max(4096), canvasId: z.uuid(),
  canvasPath: z.string().min(1).max(4096), nodeId: z.string().min(1).max(256),
  name: z.string().max(255), kind: z.enum(["node", "group"]),
});
export type NodeReference = z.infer<typeof nodeReferenceSchema>;

export const canvasSchemas = {
  getProjectTags: z.strictObject({ canvasId }),
  saveProjectTag: z.strictObject({ canvasId, id: z.string().min(1).max(128).optional(), name: projectTagSchema.shape.name, color: projectTagSchema.shape.color }),
  setNodeTags: z.strictObject({ canvasId, nodeIds: z.array(nodeId).min(1).max(64), add: tagIds.default([]), remove: tagIds.default([]) }).refine(value => !value.add.some(id => value.remove.includes(id)), "同一标签不能同时添加和移除"),
  resolveNodeReference: z.strictObject({ reference: z.union([nodeReferenceSchema, z.string().min(1).max(16384)]) }),
  getCanvas: z.strictObject({
    canvasId,
    include: z.array(z.enum(["canvases", "nodeTypes"])).max(2).optional(),
    cursor,
    limit: z.number().int().min(1).max(100).default(30),
  }),
  findCanvasNodes: z.strictObject({
    canvasId,
    tagIds: tagIds.optional().describe("同时包含这些标签 ID；先用 getProjectTags 查询项目标签。"),
    query: z.string().max(200).optional(),
    types: z.array(nodeId).max(20).optional(),
    selectedOnly: z.boolean().optional(),
    cursor,
    limit: z.number().int().min(1).max(100).default(30),
  }),
  getCanvasNodes: z.strictObject({
    canvasId,
    nodeIds: nodeIds.refine(value => new Set(value).size === value.length, "nodeIds 不能重复，请先去重"),
    fields: z.array(z.enum(["label", "type", "position", "ports", "data", "outputs"])).max(6).default(["label", "type", "position"]),
    dataKeys: z.array(nodeId).min(1).max(20).optional(),
    path: z.array(z.string().max(256)).min(1).max(64)
      .refine(value => ["label", "type", "position", "ports", "data", "outputs"].includes(value[0]!), "path 必须从节点投影字段开始")
      .refine(value => new TextEncoder().encode(JSON.stringify(value)).byteLength <= 2048, "path 的 JSON UTF-8 长度不能超过 2048 字节").optional(),
    valueOffset: z.number().int().min(0).default(0),
    valueLimit: z.number().int().min(1).max(100).default(30),
    textOffset: z.number().int().min(0).default(0),
    textLimit: z.number().int().min(1).max(4000).default(1000),
    cursor,
  }).refine(value => Boolean(value.path) || (value.textOffset === 0 && value.valueOffset === 0), "textOffset 或 valueOffset 大于 0 时必须提供 path"),
  getCanvasEdges: z.strictObject({
    canvasId,
    nodeIds: nodeIds.optional(),
    direction: z.enum(["incoming", "outgoing", "both"]).default("both"),
    cursor,
    limit: z.number().int().min(1).max(200).default(100),
  }),
  getNodeTools: z.strictObject({
    canvasId,
    nodeIds: nodeIds.refine(value => new Set(value).size === value.length, "nodeIds 不能重复，请先去重"),
    names: z.array(nodeId).min(1).max(20).optional(),
    cursor,
    limit: z.number().int().min(1).max(50).default(20),
  }),
  addCanvas: z.strictObject({ name: z.string().trim().min(1).max(120).optional() }),
  switchCanvas: z.strictObject({ canvasId: z.string().min(1).max(256) }),
  renameCanvas: z.strictObject({ canvasId, name: z.string().trim().min(1).max(120) }),
  addNode: z.strictObject({ canvasId, type: z.string().min(1), position, label: z.string().trim().min(1).max(200).optional(), groupId: nodeId.optional() }),
  addGroup: z.strictObject({ canvasId, position, label: z.string().trim().min(1).max(200), groupType: z.enum(["character", "map", "prop"]).optional() }),
  setGroupLayout: z.strictObject({ canvasId, groupId: nodeId, enabled: z.boolean(), gap: z.number().int().min(0).max(1000).optional(), width: z.number().min(120).max(20000).optional(), height: z.number().min(80).max(20000).optional(), once: z.boolean().optional() }),
  setGroupType: z.strictObject({ canvasId, groupId: nodeId, groupType: z.enum(["character", "map", "prop"]).nullable() }),
  reorderGroupNodes: z.strictObject({ canvasId, groupId: nodeId, nodeIds: nodeIds.refine(ids => new Set(ids).size === ids.length, "nodeIds 不能重复"), index: z.number().int().nonnegative() }),
  detachGroupNodes: z.strictObject({ canvasId, nodeIds: nodeIds.refine(ids => new Set(ids).size === ids.length, "nodeIds 不能重复") }),
  deleteNodes: z.strictObject({ canvasId, nodeIds: z.array(nodeId).min(1).max(64) }),
  moveNodes: z.strictObject({ canvasId, moves: z.array(z.strictObject({ nodeId, position })).min(1).max(64) }),
  renameNodes: z.strictObject({ canvasId, renames: z.array(z.strictObject({ nodeId, label: z.string().trim().min(1).max(200) })).min(1).max(64) }),
  connectNodes: z.strictObject({
    canvasId,
    connections: z.array(z.strictObject({ source: nodeId, sourceHandle: z.string().min(1), target: nodeId, targetHandle: z.string().min(1) })).min(1).max(64),
  }),
  deleteEdges: z.strictObject({ canvasId, edgeIds: z.array(z.string().min(1).max(256)).min(1).max(64) }),
  selectNodes: z.strictObject({ canvasId, nodeIds: z.array(nodeId) }),
  arrangeCanvas: z.strictObject({ canvasId }),
  fitCanvas: z.strictObject({ canvasId, nodeIds: z.array(nodeId).optional() }),
  nodeTools: z.strictObject({ canvasId, nodeId, name: z.templateLiteral(["node:", z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/)]), args: z.record(z.string(), z.json()) }),
};

export type CanvasOperationName = keyof typeof canvasSchemas;
export type CanvasRequest = {
  [Name in CanvasOperationName]: { name: Name; args: z.output<(typeof canvasSchemas)[Name]> };
}[CanvasOperationName];

export const canvasOperations = [
  { name: "getProjectTags", label: "读取项目标签", description: "读取当前项目共用的标签 ID、名称与颜色。标签独立于组类型及系统生成状态；按标签找节点时将 ID 传给 findCanvasNodes.tagIds，多个标签同时匹配。", parameters: canvasSchemas.getProjectTags },
  { name: "saveProjectTag", label: "创建或修改项目标签", description: "省略 id 新建标签，传 id 修改已有标签名称或颜色；同名复用，名称限 24 字，颜色为 #RRGGBB。修改在项目所有画布生效，不改变节点内容或生成媒体。", parameters: canvasSchemas.saveProjectTag },
  { name: "setNodeTags", label: "批量修改节点标签", description: "对 nodeIds 的所有类型节点（含组）添加 add、移除 remove 中的标签 ID，保留其他标签。先查询真实标签和节点，单节点最多 32 个标签；本操作支持撤销，不触发生成、不改变组类型或任务状态。", parameters: canvasSchemas.setNodeTags },
  { name: "addGroup", label: "新建节点组", description: "在目标画布的 position 创建空节点组，label 为组名，groupType 可选 character 角色、map 地图或 prop 道具。返回组 ID；后续 addNode 的 groupId 可将新节点直接放入此组，自动排列用 setGroupLayout。先查已有组避免同一资产重复创建，不移动原剧本、不触发生成。", parameters: canvasSchemas.addGroup },
  { name: "resolveNodeReference", label: "解析节点引用", description: "解析用户粘贴的 toonflow.nodeRef JSON 引用，按稳定画布 ID 和节点 ID 精确找到当前项目内的对象，返回当前 canvasId（路径）、nodeIds、节点摘要及组的最新直接成员。引用内 canvasId 是稳定 UUID，不能直接当作其他工具的 canvasId 路径使用；先解析再读取最新状态和操作。名称和路径只是提示，改名不影响定位；跨项目、已删除、重复 ID 或类型不符时拒绝，不按同名对象猜测。复制引用不授权生成或删除。", parameters: canvasSchemas.resolveNodeReference },
  { name: "setGroupType", label: "设置组类型", description: "设置节点组的分类：character 角色、map 地图、prop 道具；传 null 清除类型。类型独立于组名和背景色，不限制组内节点，也不触发生成。保存到组的 data.groupType。", parameters: canvasSchemas.setGroupType },
  { name: "setGroupLayout", label: "设置组自动排列", description: "开启或关闭按组框宽高自适应的紧凑排列；不设横纵方向或固定列数。节点保持自身尺寸，按排序优先在给定框内寻找靠近左上的空位，远近按组框宽高比例计算，可填补空隙；不保证全局最优装箱。width 为期望宽度 120 到 20000，height 为期望高度 80 到 20000；宽高保留，空间不足时只撑开必要边界，避免重叠和裁切。gap 是统一边缘间距，0 到 1000，默认 16，0 表示贴合。enabled:false 为自由摆放，关闭保留当前位置；配合 once:true 只整理一次，仍保持自由。只调整布局，不修改连线或生成媒体。", parameters: canvasSchemas.setGroupLayout },
  { name: "reorderGroupNodes", label: "组内插队排序", description: "把自动排列组中的直接成员按 nodeIds 顺序插入 index（从 0 开始，按移除这些成员之后的 order 计数）。这是紧凑排布的放置优先顺序，不是固定行列或绝对位置；后续节点可填补上方空隙。只调整排序与位置，不修改连线或生成媒体。", parameters: canvasSchemas.reorderGroupNodes },
  { name: "detachGroupNodes", label: "节点脱离组", description: "显式解除节点与直接父组的关系，移到组外最近空位；嵌套时提升到外层组。节点、连线、素材和生成任务保留，原组自动补位。", parameters: canvasSchemas.detachGroupNodes },
  { name: "getCanvas", label: "画布概览", description: "读取目标画布的 ID、节点数、连线数、选中数量和视口，不返回全部节点、连线或函数。include 按需选择 canvases（画布列表）或 nodeTypes（availableNodeTypes），二者共用 cursor/limit 分页。已知节点 ID 时可直接读取节点。所有读取工具每次最多 64 KiB，返回 hasMore/nextCursor；继续分页须保留原参数，仅替换 cursor。cursor 失效时重新查询。canvasId 可选，指定后读取该画布而不切换界面；省略时使用本轮绑定的画布。不要直接修改画布 JSON。", parameters: canvasSchemas.getCanvas },
  { name: "findCanvasNodes", label: "查找画布节点", description: "按 query（节点 ID 或完整名称）、types 和 selectedOnly 筛选节点，省略筛选时分页列举；返回 nodes 简要信息，其中名称预览最多 512 字符，不返回正文和函数定义。limit 默认 30、最多 100，每次最多扫描 2000 个节点。totalNodes 是画布节点总数而非命中数；selectedOnly 按各页读取时的选择状态筛选，并非冻结快照。即使 nodes 为空，hasMore 为 true 仍须使用 nextCursor 继续扫描。处理全部节点时逐批完成并保留摘要和游标，避免将各页详情不断堆进上下文。", parameters: canvasSchemas.findCanvasNodes },
  { name: "getCanvasNodes", label: "读取节点详情", description: "按已知且不重复的 nodeIds 读取最多 20 个节点，fields 默认 label/type/position；按需指定 ports、data、outputs。dataKeys 仅选择 data 的自身属性。path 可读取投影字段下的嵌套值，如 ['data','promptModel']，仅访问自身属性，ports 对应 data.handles。path 返回 value，数组/对象按 valueOffset/valueLimit 分页（默认 30、最多 100），字符串按 textOffset/textLimit 分段（默认 1000、最多 4000 字符）。textOffset 或 valueOffset 大于 0 时必须提供 path。检查每节点 truncated 的路径、total、nextOffset，沿该路径继续读取，不能把截断当完整。已有文本文件路径应交给文件读取工具。响应受 64 KiB 限制，hasMore 时保留参数用 nextCursor 继续。", parameters: canvasSchemas.getCanvasNodes },
  { name: "getCanvasEdges", label: "读取画布连线", description: "分页读取 nodeIds 相关的局部连线；direction 为 incoming/outgoing/both，默认 both。省略 nodeIds 时分页遍历全图连线，limit 默认 100、最多 200，每次最多扫描 2000 条边。totalEdges 是画布连线总数而非命中数。返回 edges 与分页信息，空 edges 但 hasMore 为 true 时继续 nextCursor。查询上游时逐层限制范围，不一次展开整张图。", parameters: canvasSchemas.getCanvasEdges },
  { name: "getNodeTools", label: "查询节点函数", description: "按最多 20 个不重复的 nodeIds 查询实际注册的函数；names 可筛选完整 node:函数名，limit 默认 20、最多 50。返回 nodeTools，每项含 nodeId/name/description/parameters；函数 schema 保持完整，单项过大时明确报错。根据查询到的 schema 构造参数再调用 nodeTools，不猜测函数名或参数。hasMore 时用 nextCursor 继续。", parameters: canvasSchemas.getNodeTools },
  { name: "addCanvas", label: "新增画布", description: "在当前工作区创建空白画布 JSON 并切换到新画布。name 可选且不含 .json 扩展名；省略时自动使用未占用的画布N，同名文件不会被覆盖。返回新画布状态，本轮后续调用可继续新增节点。", parameters: canvasSchemas.addCanvas },
  { name: "switchCanvas", label: "切换画布", description: "先从 getCanvas({include:['canvases']}) 分页获取 canvasId，再切换激活画布。等待当前修改保存，返回新画布概览，本轮后续操作继续作用于新画布。", parameters: canvasSchemas.switchCanvas },
  { name: "renameCanvas", label: "重命名画布", description: "重命名当前工作区画布，同时修改对应 JSON 文件名。省略 canvasId 时重命名本轮绑定的画布；指定后重命名目标画布而不切换显示。name 不含 .json 扩展名，不会覆盖已有文件，返回重命名后的画布概览。", parameters: canvasSchemas.renameCanvas },
  { name: "addNode", label: "新增节点", description: "在目标画布的画布坐标 position 新增节点，type 必须来自 getCanvas({include:['nodeTypes']}) 的 availableNodeTypes。返回新增节点信息；节点函数通过 getNodeTools 按需查询。", parameters: canvasSchemas.addNode },
  { name: "deleteNodes", label: "删除节点", description: "从目标画布批量删除指定 nodeIds 的节点及其连接边；同一批次内的父子节点可以一起删除，任一节点校验失败则整体不执行。返回 removedEdgeCount、最多 100 项 removedEdgeIds 及 truncated；截断只影响删除回执，不代表仅删除了部分连线。", parameters: canvasSchemas.deleteNodes },
  { name: "moveNodes", label: "移动节点", description: "将目标画布指定节点批量移动到各自的画布坐标 position，一次可传入多个节点，任一项校验失败则整体不执行。", parameters: canvasSchemas.moveNodes },
  { name: "renameNodes", label: "重命名节点", description: "批量修改目标画布指定节点的显示名称，一次可传入多个节点，任一项校验失败则整体不执行。", parameters: canvasSchemas.renameNodes },
  { name: "connectNodes", label: "连接节点", description: "批量连接目标画布的输出端口 sourceHandle 和输入端口 targetHandle，一次可传入多组连接。先用 getCanvasNodes 的 ports 字段确认目标节点与端口；沿用画布和节点的连接校验，任一项校验失败则整体不执行。", parameters: canvasSchemas.connectNodes },
  { name: "deleteEdges", label: "删除连线", description: "从目标画布批量删除指定 edgeIds 的连线，任一项校验失败则整体不执行。", parameters: canvasSchemas.deleteEdges },
  { name: "selectNodes", label: "选择节点", description: "选择目标画布中指定 nodeIds 的节点；传空数组取消节点选择。", parameters: canvasSchemas.selectNodes },
  { name: "arrangeCanvas", label: "整理画布", description: "根据节点实际尺寸和连线，将目标画布的全部顶层节点从左到右自动排列，并适应视图。子节点保持相对位置，不修改内容、连线或选择，不触发生成。返回 arrangedCount、最多 100 项 arrangedNodeIds、truncated 和 viewport；truncated 仅指 ID 回执缩略，不代表仅整理了部分节点。节点尺寸未就绪或存在不可移动节点时拒绝整理。仅在需要整理整幅画布时调用；局部调整使用 moveNodes，单纯查看使用 fitCanvas。", parameters: canvasSchemas.arrangeCanvas },
  { name: "fitCanvas", label: "适应画布", description: "调整目标画布视口以展示 nodeIds 指定的节点；省略 nodeIds 则展示全部节点。返回 fitted、viewport、nodeCount，传入 nodeIds 时另返回最多 100 项 nodeIds 和 truncated；截断只影响回执。", parameters: canvasSchemas.fitCanvas },
  { name: "nodeTools", label: "调用节点函数", description: "调用目标画布节点注册的 node:functionName。先通过 getNodeTools 读取该节点实际函数的完整 parameters，再按 schema 填写 args。新建节点可在同轮查询和调用；不要通过修改画布 JSON 代替节点函数。返回值由具体业务函数决定，五个画布读取工具的 64 KiB 限制不适用于此执行入口。", parameters: canvasSchemas.nodeTools },
] as const;
