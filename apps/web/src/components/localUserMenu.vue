<template>
  <div class="localUserMenu" :class="{ compact, workspace: variant === 'workspace' }">
    <el-dropdown :placement="variant === 'sidebar' ? 'top-start' : 'bottom-end'" trigger="click" @command="handleCommand">
      <button class="profileTrigger" type="button" :title="localProfile.nickname" :aria-label="`${localProfile.nickname}，本地用户菜单`" aria-haspopup="menu">
        <span class="avatar" aria-hidden="true"><img v-if="localProfile.avatar" :src="localProfile.avatar" alt="" /><span v-else>{{ initial }}</span></span>
        <span v-if="!compact" class="profileText"><strong>{{ localProfile.nickname }}</strong><span v-if="variant === 'sidebar'">本地模式</span></span>
        <icon-chevron-down v-if="!compact" class="menuChevron" :size="14" aria-hidden="true" />
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="profile" :icon="IconUserCircle">编辑本地资料</el-dropdown-item>
          <el-dropdown-item command="settings" :icon="IconSettings" divided>设置</el-dropdown-item>
          <el-dropdown-item command="about" :icon="IconInfoCircle">关于 myDream</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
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
import { computed, ref, useId, watch } from "vue";
import { ElMessage } from "element-plus";
import { IconInfoCircle, IconSettings, IconUserCircle } from "@tabler/icons-vue";
import { localProfile, saveLocalProfile } from "@/stores/localProfile";

withDefaults(defineProps<{ compact?: boolean; variant?: "sidebar" | "workspace" }>(), { compact: false, variant: "sidebar" });
const emit = defineEmits<{ openSettings: []; openAbout: []; editingChange: [visible: boolean] }>();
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
.localUserMenu {
  width: 100%;
  :deep(.el-dropdown) { width: 100%; }
  .profileTrigger {
    display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 10px;
    color: var(--el-text-color-primary); background: transparent; border: 1px solid transparent; border-radius: 12px; font: inherit; cursor: pointer; text-align: start;
    &:hover { background: var(--el-fill-color-light); }
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
    .avatar { display: grid; place-items: center; flex: 0 0 34px; width: 34px; height: 34px; overflow: hidden; border-radius: 50%; background: linear-gradient(135deg, #7c6dd8, #496e9d); color: #fff; font-size: 16px; img { width: 100%; height: 100%; object-fit: cover; } }
    .profileText { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 3px; strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 550; } > span { color: var(--el-text-color-secondary); font-size: 11px; } }
    .menuChevron { flex-shrink: 0; color: var(--el-text-color-secondary); }
  }
  &.compact .profileTrigger { justify-content: center; padding: 6px 0; }
  @media (max-width: 900px) { &:not(.workspace) .profileTrigger { justify-content: center; padding: 6px 0; .profileText, .menuChevron { display: none; } } }
  &.workspace { width: auto; max-width: 190px; .profileTrigger { padding: 5px 8px; background: var(--el-bg-color-overlay); border-color: var(--el-border-color-lighter); .avatar { flex-basis: 28px; width: 28px; height: 28px; font-size: 14px; } } }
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
