import { randomUUID } from "node:crypto";
import conf from "@/utils/conf";
import { localProfileSchema } from "@/lib/localProfile";

export function read() {
  const settings = conf.get("settings", {});
  const parsed = localProfileSchema.safeParse(settings.localProfile);
  if (parsed.success) return parsed.data;
  const raw = settings.localProfile && typeof settings.localProfile === "object" && !Array.isArray(settings.localProfile)
    ? settings.localProfile as Record<string, unknown> : {};
  const profile = {
    id: localProfileSchema.shape.id.safeParse(raw.id).success ? raw.id as string : randomUUID(),
    nickname: localProfileSchema.shape.nickname.safeParse(raw.nickname).data?.trim() ?? "本地创作者",
    avatar: localProfileSchema.shape.avatar.safeParse(raw.avatar).data ?? "",
  };
  conf.set("settings", { ...settings, localProfile: profile });
  return profile;
}

export function apply(settings: Record<string, unknown>) {
  const previous = read();
  // 兼容尚未携带本地资料的完整设置快照，避免其他设置保存时丢失身份。
  const profile = settings.localProfile === undefined ? previous : localProfileSchema.parse(settings.localProfile);
  if (profile.id !== previous.id) throw Object.assign(new Error("本地用户标识不可更改"), { status: 400 });
  profile.nickname = profile.nickname.trim();
  settings.localProfile = profile;
}
