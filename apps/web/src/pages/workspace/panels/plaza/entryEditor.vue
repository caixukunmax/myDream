<template>
  <form class="editor" @submit.prevent="save">
    <h3>{{ original ? '编辑' : '创建' }}{{ draft.kind }}</h3>
    <label>名称<input v-model.trim="draft.title" maxlength="80" required placeholder="输入素材名称" /></label>
    <div v-if="draft.kind === '角色'" class="tags">
      <select v-for="(options, i) in filters" :key="i" v-model="tags[i]" :aria-label="options[0]">
        <option value="">{{ options[0] }}</option><option v-for="value in options.slice(1)" :key="value">{{ value }}</option>
      </select>
    </div>
    <paletteEditor v-if="draft.colors" v-model="draft.colors" />
    <template v-if="draft.kind === '特效' || draft.kind === '风格'">
      <label>作者<input v-model.trim="draft.author" placeholder="可选" maxlength="60" /></label>
      <label>适配模型<input v-model.trim="draft.model" placeholder="可选" maxlength="100" /></label>
    </template>
    <label>说明<textarea v-model="draft.description" maxlength="2000" rows="2" placeholder="可选" /></label>
    <p>仅引用所选本地文件，移动原件后需重新关联。{{ imagesOnly ? '支持 JPG、PNG、WebP 等图片。' : '支持图片和 MP4、WebM 等视频。' }}</p>
    <button class="browse" type="button" :disabled="loading || busy" @click="browse"><icon-folder-open :size="16" />{{ loading ? '读取中…' : '选择素材所在文件夹' }}</button>
    <p v-if="directory" class="path" :title="directory">{{ directory }}</p>
    <label v-for="(name, i) in slots" :key="i">{{ name }}
      <select :value="files[i]?.directory === directory ? files[i]?.path : ''" @change="selectFile(i, $event)">
        <option value="">{{ files[i] && files[i]?.directory !== directory ? files[i]?.path : '待导入' }}</option>
        <option v-for="path in choices" :key="path" :value="path">{{ path }}</option>
      </select>
    </label>
    <p v-if="error || failure" role="alert">{{ error || failure }}</p>
    <footer>
      <button type="button" :disabled="busy" @click="emit('cancel')">取消</button>
      <button class="save" type="submit" :disabled="busy || loading || !draft.title || (!draft.colors && !files[0])">{{ busy ? '保存中…' : '确认保存' }}</button>
    </footer>
    <workspacePicker ref="picker" hideTrigger />
  </form>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import paletteEditor from "./paletteEditor.vue";
import { IconFolderOpen } from "@tabler/icons-vue";
import workspacePicker from "@/pages/home/workspacePicker.vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { filters, roleViews, type Entry, type Kind, type Media } from "./catalog";

const props = defineProps<{ kind: Kind; original?: Entry; busy: boolean; failure: string }>();
const emit = defineEmits<{ save: [entry: Entry]; cancel: [] }>();
const draft = ref<Entry>({
  ...props.original, id: props.original?.id ?? crypto.randomUUID(), kind: props.kind,
  title: props.original?.unnamed ? "" : props.original?.title ?? "", source: props.original?.source ?? "我的" + props.kind,
  colors: props.original?.colors?.slice() ?? (props.kind === "配色" ? ["#151515", "#474747", "#777777", "#aaaaaa", "#eeeeee"] : undefined),
});
const tags = ref(props.original?.tags?.slice() ?? ["", "", ""]);
const files = ref<(Media | null)[]>(props.original?.files?.slice() ?? []);
const picker = ref<InstanceType<typeof workspacePicker>>();
const directory = ref(""), choices = ref<string[]>([]), error = ref(""), loading = ref(false);
const slots = computed(() => props.kind === "角色" ? roleViews : [props.kind === "配色" ? "封面（可选）" : "预览素材"]);
const imagesOnly = ["角色", "配色", "构图"].includes(props.kind);

async function browse() {
  loading.value = true;
  error.value = "";
  try {
    const folder = await picker.value?.chooseDirectory();
    if (!folder) return;
    const listing = await useWorkspaceFiles(folder).list();
    const allowed = imagesOnly ? /\.(png|jpe?g|webp|avif|gif)$/i : /\.(png|jpe?g|webp|avif|gif|mp4|m4v|mov|webm)$/i;
    directory.value = listing.directory;
    choices.value = listing.entries.filter(item => item.type === "file" && allowed.test(item.name)).map(item => item.path);
    if (!choices.value.length) error.value = "此文件夹内没有匹配的素材，请选择直接包含文件的目录";
  } catch { error.value = "目录读取失败，请检查访问权限"; }
  finally { loading.value = false; }
}
function selectFile(index: number, event: Event) {
  const path = (event.target as HTMLSelectElement).value;
  if (!path || !choices.value.includes(path)) return;
  files.value[index] = { path, directory: directory.value };
  if (index === 0 && !draft.value.title) draft.value.title = path.replace(/\.[^.]+$/, "").slice(0, 80);
}
function save() {
  if (props.busy || loading.value || !draft.value.title || (!draft.value.colors && !files.value[0])) return;
  const changed = draft.value.colors?.length !== props.original?.colors?.length || draft.value.colors?.some((color, index) => color !== props.original?.colors?.[index]);
  emit("save", { ...draft.value, unnamed: false, approximate: changed ? false : draft.value.approximate, files: files.value, tags: tags.value });
}
</script>

<style scoped lang="scss">
.editor {
  width: min(500px, 94%); max-height: 100%; overflow: auto; margin: auto; padding: 18px; background: #222; border-radius: 16px; box-sizing: border-box;
  h3 { font-size: 16px; margin: 0 0 15px; }
  label { display: block; font-size: 12px; color: #bbb; margin-bottom: 12px; }
  input, select, textarea, button { box-sizing: border-box; border-radius: 8px; font: inherit; background: #333; color: white; border: 1px solid #444; padding: 8px; min-width: 0; width: 100%; margin-top: 5px; }
  button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; }
  textarea { resize: vertical; }
  .tags, footer { display: flex; gap: 6px; margin: 0 0 10px; }
  p { color: #aaa; line-height: 1.6; font-size: 12px; }
  .path { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .browse { margin-bottom: 10px; }
  [role=alert] { color: #ffafa4; }
  footer { justify-content: flex-end; margin: 12px 0 0; button { width: auto; padding: 8px 16px; } .save { color: #151515; background: white; } }
  button:disabled { cursor: default; opacity: .4; }
}
</style>
