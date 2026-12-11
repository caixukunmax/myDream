import { computed } from "vue";
import { localProfileSchema, type LocalProfile } from "@toonflow/server/localProfile";
import { settings, saveSettings } from "./settings";

export const localProfile = computed<LocalProfile>(() => localProfileSchema.safeParse(settings.value.localProfile).data
  ?? { id: "", nickname: "本地创作者", avatar: "" });

export function saveLocalProfile(nickname: string, avatar: string) {
  return saveSettings(current => {
    const previous = localProfileSchema.parse(current.localProfile);
    return { localProfile: localProfileSchema.parse({ id: previous.id, nickname: nickname.trim(), avatar }) };
  });
}
