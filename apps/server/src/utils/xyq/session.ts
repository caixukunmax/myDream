import { credentialId, getXyqConfig, preferenceRevision, type XyqConfig } from "./config";

const submissions = new Map<string, Promise<void>>();
export async function withXyqSubmission<T>(snapshot: XyqConfig, action: (config: XyqConfig) => Promise<T>): Promise<T> {
  const key = credentialId(snapshot);
  const next = (submissions.get(key) ?? Promise.resolve()).then(async () => {
    const current = await getXyqConfig();
    // 只继承同一偏好版本的自动回填；用户保存的新设置不改变已发起请求的选择。
    const config = credentialId(current) === key && preferenceRevision(current) === preferenceRevision(snapshot) ? current : snapshot;
    return action(config);
  });
  const tail = next.then(() => {}, () => {});
  submissions.set(key, tail);
  try { return await next; }
  finally { if (submissions.get(key) === tail) submissions.delete(key); }
}
export function reusableXyqThread(config: XyqConfig) {
  if (!config.reuseCanvas || !/^[a-zA-Z0-9_-]{1,256}$/.test(config.threadId)) return "";
  return config.threadId;
}
