<template>
  <div class="localUserMenu" :class="{ compact, workspace: variant === 'workspace' }">
    <el-popover ref="profileMenu" :placement="variant === 'sidebar' ? 'top-start' : 'bottom-end'" trigger="click" :width="310" :showArrow="false" :offset="5" popperClass="profilePopover" @show="readBalance">
      <template #reference>
        <button class="profileTrigger" type="button" :title="localProfile.nickname" :aria-label="`${localProfile.nickname}，本地用户菜单`" aria-haspopup="dialog">
          <span class="avatar" aria-hidden="true"><img v-if="localProfile.avatar" :src="localProfile.avatar" alt="" /><span v-else>{{ initial }}</span></span>
          <span v-if="!compact" class="profileText">{{ localProfile.nickname }}</span>
          <span v-if="!compact && balance" class="points" :title="'LibTV · ' + balance.name + ' · ' + balance.plan"><icon-bolt :size="15" />{{ balance.total.toLocaleString() }}</span>
        </button>
      </template>
      <div class="profilePanel" role="dialog" aria-label="本地用户菜单" @keydown.esc="profileMenu?.hide()">
        <button class="identity" type="button" @click="handleCommand('profile')">
          <span class="avatar" aria-hidden="true"><img v-if="localProfile.avatar" :src="localProfile.avatar" alt="" /><span v-else>{{ initial }}</span></span>
          <span class="userText"><strong>{{ localProfile.nickname }}</strong><small>本地账号</small></span>
          <span>编辑资料</span>
        </button>
        <button type="button" class="channelLink" @click="handleCommand('mediaModel')">
          <span v-if="balance" class="accountLine"><span>LibTV · {{ balance.name }}</span><small>{{ balance.plan }}</small></span>
          <span class="accountLine">{{ balance ? "积分余额" : "媒体模型与积分" }}<strong v-if="balance" :title="'上次读取 ' + new Date(balance.updatedAt).toLocaleString()">{{ balance.total.toLocaleString() }} 点</strong><icon-chevron-right :size="14" /></span>
        </button>
        <div class="menuRow"><icon-contrast :size="16" />外观
          <div class="themes">
            <button v-for="theme in themes" :key="theme.id" type="button" :title="theme.name" :aria-label="theme.name" :aria-pressed="uiSettings.theme === theme.id" @click="updateUiSettings({ theme: theme.id })"><component :is="theme.icon" :size="14" /></button>
          </div>
        </div>
        <button type="button" class="menuRow" @click="handleCommand('settings')"><icon-settings :size="16" />设置</button>
        <button type="button" class="menuRow" @click="handleCommand('about')"><icon-info-circle :size="16" />关于 myDream</button>
      </div>
    </el-popover>
    <el-dialog v-model="visible" title="本地资料" width="min(420px, calc(100vw - 32px))" alignCenter appendToBody :closeOnClickModal="false" :closeOnPressEscape="!busy" :showClose="!busy">
      <form class="profileEditor" @submit.prevent="save">
        <div class="avatarEditor">
          <span class="avatarPreview" aria-hidden="true"><img v-if="avatar" :src="avatar" alt="" /><span v-else>{{ Array.from(nickname.trim())[0] || '本' }}</span></span>
          <div class="avatarActions">
            <input ref="avatarInput" type="file" accept="image/png,image/jpeg,image/webp" hidden :disabled="busy" @change="selectAvatar" />
            <el-button :loading="readingAvatar" :disabled="busy" @click="avatarInput?.click()">选择头像</el-button>
            <el-button text :disabled="busy || !avatar" @click="avatar = ''">恢复默认</el-button>
            <span>PNG、JPEG、WebP，最大 8 MB</span>
          </div>
        </div>
        <label class="nicknameLabel" :for="nicknameId">昵称</label>
        <el-input :id="nicknameId" v-model="nickname" :maxlength="32" showWordLimit :disabled="busy" autocomplete="off" />
        <p class="localHint">资料仅保存在本机，无需登录。</p>
      </form>
      <template #footer>
        <el-button :disabled="busy" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="busy || !nickname.trim()" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, useId, watch } from "vue";
import { ElMessage, type PopoverInstance } from "element-plus";
import { IconBolt, IconChevronRight, IconContrast, IconDeviceDesktop, IconInfoCircle, IconMoon, IconSettings, IconSun } from "@tabler/icons-vue";
import { uiSettings, updateUiSettings } from "@/stores/settings";
import { actualPlatform } from "@/lib/platform";
import { libtvChannel, libtvRevision } from "@/lib/libtvSession";
import http from "@/lib/http";
import { localProfile, saveLocalProfile } from "@/stores/localProfile";

const props = withDefaults(defineProps<{ compact?: boolean; variant?: "sidebar" | "workspace" }>(), { compact: false, variant: "sidebar" });
const emit = defineEmits<{ openSettings: []; openAbout: []; editingChange: [visible: boolean] }>();
const profileMenu = ref<PopoverInstance>();
const openSettingsPanel = inject<(id: string) => void>("openSettingsPanel");
const themes = [
  { id: "dark", name: "深色", icon: IconMoon },
  { id: "light", name: "浅色", icon: IconSun },
  { id: "system", name: "跟随系统", icon: IconDeviceDesktop },
];
type BalanceAccount = { name: string; personal: boolean; plan: string; total: number; updatedAt: number };
const balance = ref<BalanceAccount>();
let request = 0;
async function readBalance() {
  const id = ++request;
  if (!actualPlatform.isLocalDesktop || !libtvChannel.value.enabled) {
    balance.value = undefined;
    return;
  }
  // 只读已连接的网页余额快照，不触发授权或连接。
  const data = await http<{ linked: boolean; notice?: string; account?: BalanceAccount }>({ method: "GET", url: "/api/libtv/balance" }).catch(() => null);
  if (id === request) balance.value = data?.linked && !data.notice && data.account?.personal ? data.account : undefined;
}
watch([() => libtvChannel.value.enabled, libtvRevision], () => {
  balance.value = undefined;
  void readBalance();
}, { immediate: props.variant === "sidebar" });
window.addEventListener("mediaConsumptionChanged", readBalance);
onBeforeUnmount(() => { request++; window.removeEventListener("mediaConsumptionChanged", readBalance); });
const initial = computed(() => Array.from(localProfile.value.nickname)[0] || "本");
const visible = ref(false), saving = ref(false), readingAvatar = ref(false);
const busy = computed(() => saving.value || readingAvatar.value);
const nickname = ref(""), avatar = ref("");
const nicknameId = useId();
const avatarInput = ref<HTMLInputElement>();
watch(visible, opened => {
  emit("editingChange", opened);
  if (!opened) return;
  nickname.value = localProfile.value.nickname;
  avatar.value = localProfile.value.avatar;
});
function handleCommand(command: string) {
  profileMenu.value?.hide();
  if (command === "mediaModel") openSettingsPanel?.("mediaModel");
  if (command === "profile") visible.value = true;
  if (command === "settings") emit("openSettings");
  if (command === "about") emit("openAbout");
}
async function selectAvatar(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || busy.value) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    ElMessage.error("请选择不超过 8 MB 的 PNG、JPEG 或 WebP 图片");
    return;
  }
  readingAvatar.value = true;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法处理头像，请重试");
    const side = Math.min(bitmap.width, bitmap.height);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
    const result = canvas.toDataURL("image/webp", 0.88);
    if (result.length > 350000) throw new Error("头像过大，请换一张图片");
    avatar.value = result;
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "图片无法读取，请重新选择"); }
  finally { bitmap?.close(); readingAvatar.value = false; }
}
async function save() {
  if (busy.value || !nickname.value.trim()) return;
  saving.value = true;
  try {
    await saveLocalProfile(nickname.value, avatar.value);
    visible.value = false;
    ElMessage.success("本地资料已保存");
  } catch { ElMessage.error("本地资料保存失败，请重试"); }
  finally { saving.value = false; }
}
</script>

<style scoped lang="scss">
.avatar {
  display: grid; place-items: center; flex: none; width: 18px; height: 18px; overflow: hidden; border-radius: 50%;
  background: radial-gradient(circle at 35% 25%, #94caff, #5969ba 50%, #252543); color: white; font-size: 11px;
  img { width: 100%; height: 100%; object-fit: cover; }
}
.localUserMenu {
  width: 100%;
  .profileTrigger {
    display: flex; align-items: center; gap: 9px; width: 100%; height: 36px; min-width: 0; padding: 0 10px;
    color: var(--el-text-color-primary); background: transparent; border: 0; border-radius: 8px; font: inherit; font-size: 14px; cursor: pointer; text-align: start;
    &:hover, &[aria-expanded="true"] { background: var(--el-fill-color-light); }
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
    .profileText { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .points { display: flex; gap: 3px; align-items: center; color: var(--el-text-color-secondary); font-size: 13px; }
  }
  &.compact .profileTrigger { justify-content: center; padding: 0; }
  @media (max-width: 900px) { &:not(.workspace) .profileTrigger { justify-content: center; padding: 0; .profileText, .points { display: none; } } }
  &.workspace { width: 32px; .profileTrigger { height: 32px; border-radius: 50%; .avatar { width: 24px; height: 24px; font-size: 12px; } } }
}
.profilePanel {
  color: var(--el-text-color-primary); font-size: 13px;
  button { background: transparent; color: inherit; cursor: pointer; font: inherit; text-align: start; border: 0; border-radius: 7px;
    &:hover { background: var(--el-fill-color); }
    &:focus-visible { outline: 2px solid var(--el-color-primary); }
  }
  .identity, .menuRow { display: flex; align-items: center; width: 100%; padding: 0 8px; gap: 9px; height: 34px; }
  .identity {
    height: 48px; margin-bottom: 8px;
    .avatar { width: 30px; height: 30px; font-size: 14px; }
    .userText { flex: 1; min-width: 0; strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
  }
  small { font-size: 12px; color: var(--el-text-color-secondary); }
  .channelLink {
    width: 100%; background: var(--el-fill-color-light); padding: 10px 12px; margin-bottom: 10px;
    .accountLine { display: flex; align-items: center; gap: 6px;
      > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      + .accountLine { margin-top: 10px; }
      small, strong, > svg:only-child { margin-inline-start: auto; flex: none; }
    }
  }
  .themes {
    display: flex; margin-inline-start: auto; background: var(--el-fill-color); border-radius: 14px; padding: 2px;
    button { display: grid; place-items: center; width: 24px; height: 21px; border-radius: 12px; color: var(--el-text-color-secondary);
      &[aria-pressed="true"] { background: var(--el-fill-color-darker); color: var(--el-text-color-primary); }
    }
  }
}
.profileEditor {
  .avatarEditor { display: flex; align-items: center; gap: 20px; margin: 8px 0 28px;
    .avatarPreview { display: grid; place-items: center; width: 80px; height: 80px; flex-shrink: 0; overflow: hidden; border-radius: 50%; background: linear-gradient(135deg, #7c6dd8, #496e9d); color: #fff; font-size: 30px; img { width: 100%; height: 100%; object-fit: cover; } }
    .avatarActions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; :deep(.el-button) { margin: 0; } > span { width: 100%; color: var(--el-text-color-secondary); font-size: 12px; } }
  }
  .nicknameLabel { display: block; margin-bottom: 8px; color: var(--el-text-color-primary); }
  .localHint { margin: 12px 0 0; color: var(--el-text-color-secondary); font-size: 12px; }
}
</style>

<style lang="scss">
.el-popper.profilePopover {
  padding: 8px; border-radius: 12px; max-height: calc(100dvh - 56px); overflow-y: auto;
  .dark & { background: #202020; border-color: #333; }
}
</style>
