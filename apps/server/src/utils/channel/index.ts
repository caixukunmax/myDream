import { myDream } from "./myDream";
import type { Channel } from "./types";

const channels = new Map<string, Channel>([["myDream", new myDream()]]);

export function getChannel(): Channel {
  const source = channels.get(process.env.MYDREAM_CHANNEL?.trim() || "myDream");
  if (!source) throw Object.assign(new Error("渠道未配置，请检查 MYDREAM_CHANNEL"), { status: 503 });
  return source;
}
