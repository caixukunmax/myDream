// 本地桌面发行能力；不改写用户已有配置或上游独立模块。
export const appProduct = {
  name: "myDream",
  version: "2.0.1",
  identifier: "local.myDream.desktop",
  protocol: "mydream",
  localOnly: true,
  agentEnabled: false,
  releaseUrl: "https://github.com/caixukunmax/myDream/releases/latest/download",
} as const;
