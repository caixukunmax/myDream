import { connectMcpServer, isMcpUnauthorized } from "@toonflow/mcp/client";
import { z } from "zod";
import { appProduct } from "@/lib/product";
import { activeClient, expireAccess, LoginRequired, mcpAccess, resource } from "./oauth";

export type ToolSchema = { properties?: Record<string, any>; required?: string[]; oneOf?: ToolSchema[]; anyOf?: ToolSchema[] };
export interface LibTvConnection {
  clientId: string;
  schemas: Map<string, ToolSchema>;
  call(name: string, args: Record<string, unknown>, timeout?: number): Promise<Record<string, any>>;
}

export function validateTool(schemas: LibTvConnection["schemas"], name: string, args: Record<string, unknown>) {
  const schema = schemas.get(name);
  if (!schema) throw new Error("LibTV 未提供工具 " + name);
  const missing = schema.required?.filter(key => args[key] == null);
  if (missing?.length) throw new Error("LibTV " + name + " 缺少参数 " + missing.join("、"));
  const unknown = Object.keys(args).filter(key => !Object.hasOwn(schema.properties ?? {}, key));
  if (unknown.length) throw new Error("LibTV " + name + " 未声明参数 " + unknown.join("、"));
  try {
    // create_node.data 的可选编辑协议含 Zod 无法转换的 not；生成不使用该字段。
    if (name === "create_node" && !Object.hasOwn(args, "data")) {
      const { data, ...properties } = schema.properties ?? {};
      z.fromJSONSchema({ ...schema, properties }).parse(args);
    } else if (name === "inspect_media" && schema.oneOf) {
      // 这两个分支继承外层的 object 类型。显式标注后 Zod 才会校验各自的 required，避免同时命中。
      const oneOf = schema.oneOf.map(branch => ({
        type: "object" as const, ...branch,
        ...(branch.anyOf && { anyOf: branch.anyOf.map(choice => ({ type: "object" as const, ...choice })) }),
      }));
      z.fromJSONSchema({ ...schema, oneOf }).parse(args);
    } else z.fromJSONSchema(schema).parse(args);
  } catch {
    throw new Error("参数与 LibTV " + name + " 的实时协议不匹配，请重新同步模型");
  }
}

type Session = Awaited<ReturnType<typeof mcpAccess>>;

// 只对连接和只读工具发现续期重试，绝不重放业务回调。
async function discover(session: Session, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const { client, close } = await connectMcpServer({
    name: "LibTV", enabled: true, transport: "http", url: resource, headers: { Authorization: "Bearer " + session.access },
  }, { name: appProduct.name, version: appProduct.version }).catch(error => {
    if (error.mcpUnauthorized) throw new LoginRequired();
    throw new Error("无法连接 LibTV MCP，请检查网络");
  });
  try {
    const schemas = new Map<string, ToolSchema>();
    let cursor: string | undefined;
    const cursors = new Set<string>();
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined, { signal, timeout: 20000 });
      for (const tool of page.tools) schemas.set(tool.name, tool.inputSchema as ToolSchema);
      cursor = page.nextCursor;
      if (cursor && (cursors.has(cursor) || cursors.size >= 30)) throw new Error("LibTV 工具目录分页异常");
      if (cursor) cursors.add(cursor);
    } while (cursor && schemas.size < 500);
    return { client, close, schemas };
  } catch (error) {
    await close().catch(() => {});
    signal?.throwIfAborted();
    if (isMcpUnauthorized(error)) throw new LoginRequired();
    throw new Error("无法读取 LibTV 工具目录，请稍后重试");
  }
}

export async function withLibTvConnection<T>(run: (connection: LibTvConnection) => Promise<T>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  let session = await mcpAccess();
  const { client, close, schemas } = await discover(session, signal).catch(async error => {
    if (!(error instanceof LoginRequired)) throw error;
    session = await mcpAccess(session);
    return discover(session, signal).catch(failure => {
      if (failure instanceof LoginRequired) expireAccess(session);
      throw failure;
    });
  });
  try {
    if (await activeClient() !== session.client) throw new Error("LibTV 登录已变更，操作已停止");
    return await run({
      clientId: session.client,
      schemas,
      async call(name, args, timeout = 30000) {
        if (await activeClient() !== session.client) throw new Error("LibTV 授权已变更，已停止调用");
        validateTool(schemas, name, args);
        signal?.throwIfAborted();
        const result = await client.callTool({ name, arguments: args }, { timeout, signal }).catch(error => {
          signal?.throwIfAborted();
          if (isMcpUnauthorized(error)) {
            expireAccess(session);
            throw new LoginRequired();
          }
          throw new Error("LibTV MCP " + name + " 请求未确认，请检查网络或授权");
        });
        if (result.isError) {
          // 画布任务编号与 MCP 持久任务编号不通用。仅透传此明确错误码，不暴露云端原文。
          if (name === "task_status" && result.content.some(part => part.type === "text"
            && /^(?:Error executing tool task_status:\s*)?TASK_CONTEXT_UNAVAILABLE(?:\s*:|$)/.test(part.text))) {
            throw Object.assign(new Error("LibTV 无法按此编号复查，请在原画布查看任务节点"), { code: "TASK_CONTEXT_UNAVAILABLE" });
          }
          throw new Error("LibTV " + name + " 返回错误，请检查模型、项目和权限");
        }
        if (result.structuredContent) return result.structuredContent;
        for (const part of result.content) {
          if (part.type !== "text") continue;
          try {
            const data = JSON.parse(part.text);
            if (data && typeof data === "object") return data;
          } catch { /* 非结构化说明不作为任务或文件凭据。 */ }
        }
        throw new Error("LibTV " + name + " 没有返回结构化数据");
      },
    });
  } finally { await close().catch(() => {}); }
}

export function mediaCapabilities() {
  return withLibTvConnection(async ({ schemas }) => {
    const tools = ["doctor", "create_project", "target_project", "search_models", "get_model", "generation_submit", "generate_video", "task_status", "read_node", "inspect_media",
      "upload_ticket", "upload_complete", "upload_media", "create_node", "list_voices", "synthesize_speech", "design_voice"];
    return Object.fromEntries(tools.map(name => [name, schemas.get(name) ?? null]));
  });
}
