<template>
  <section class="resourcePanel" v-loading="loading">
    <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon>
      <el-button text :disabled="busy" @click="refresh">刷新状态</el-button>
    </el-alert>
    <template v-if="state">
      <div class="summaryRow">
        <div><strong>按需下载</strong><p>首次使用时获取所需文件，之后可离线使用。关闭后仍能手动下载或导入。</p></div>
        <el-switch :modelValue="state.automatic" :disabled="busy" aria-label="按需下载" @change="value => manage('automatic', { enabled: value ? '1' : '0' })" />
      </div>
      <el-alert v-if="state.offline" title="已检测到本地离线包，使用资源时会优先从本机读取。" type="success" :closable="false" />
      <div class="resourceList">
        <div v-for="row in rows" :key="row.key" class="resourceRow">
          <div class="description">
            <strong>{{ row.title }}</strong>
            <p>本地 {{ row.ready }} / {{ row.count }} 个 · {{ formatSize(row.size) }}<span v-if="row.missing">&nbsp;· 待获取 {{ formatSize(row.missing) }}</span></p>
          </div>
          <el-button link :disabled="busy || !row.cached" @click="clearCache(row.key)">清理缓存</el-button>
          <el-button class="acquireButton" :disabled="busy || !row.missing" @click="transfer(row.key)">{{ !row.missing ? '已就绪' : state.offline ? '提取' : row.ready ? '继续下载' : '下载' }}</el-button>
        </div>
      </div>
      <div v-if="busy && progress" class="progressRow" aria-live="polite">
        <span>{{ progress }}</span><el-progress :percentage="percent" />
        <el-button size="small" @click="controller?.abort()">取消</el-button>
      </div>
      <div class="summaryRow">
        <span>可清理缓存 {{ formatSize(cacheSize) }}</span>
        <div>
          <el-button :disabled="busy || !cacheSize" @click="clearCache()">清理全部</el-button>
          <el-button type="primary" :disabled="busy || !rows.some(row => row.missing)" @click="transfer()">{{ state.offline ? '全部提取' : '全部下载' }}</el-button>
        </div>
      </div>
      <div class="offlineBox">
        <strong>离线资源包</strong>
        <p>在联网电脑下载下方文件，复制到这台电脑后直接导入，无需解压。已校验的资源会保留，导入中断后可重新选择文件继续。</p>
        <p class="packName">{{ state.name }} · {{ formatSize(state.size) }}</p>
        <input ref="picker" type="file" accept=".pack" hidden @change="selectPack" />
        <el-button :disabled="busy" @click="picker?.click()">导入离线包</el-button>
        <el-button link :disabled="busy" @click="copyLink">复制下载链接</el-button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef } from "vue";
import { ElAlert, ElButton, ElMessage, ElMessageBox, ElProgress, ElSwitch, vLoading } from "element-plus";
import { appProduct } from "@mydream/server/product";
import type { ResourceGroup, ResourceStatus } from "@mydream/server/resources";

const groups = { directors: "导演色卡原图", voices: "声音库样音", handbook: "用光手册", videos: "提示词预览视频" };
const state = shallowRef<ResourceStatus>();
const picker = ref<HTMLInputElement>();
const busy = ref(false), loading = ref(true), error = ref(""), progress = ref(""), percent = ref(0);
let controller: AbortController | undefined;
const rows = computed(() => (Object.keys(groups) as ResourceGroup[]).map(key => {
  const items = state.value?.entries.filter(item => item.group === key) ?? [];
  const local = items.filter(item => item.state !== "missing");
  return { key, title: groups[key], ready: local.length, count: items.length,
    cached: local.filter(item => item.state === "cached").reduce((n, item) => n + item.size, 0),
    size: local.reduce((n, item) => n + item.size, 0),
    missing: items.reduce((n, item) => n + (item.state === "missing" ? item.length : 0), 0) };
}));
const cacheSize = computed(() => rows.value.reduce((n, row) => n + row.cached, 0));
const formatSize = (n: number) => n ? (n / 1e6).toFixed(1) + " MB" : "0 MB";
async function request(action: string, params: Record<string, string> = {}, body?: Blob, signal?: AbortSignal) {
  const res = await fetch("/api/desktop/resources?" + new URLSearchParams({ action, ...params }), {
    method: "POST", headers: { "x-mydream-desktop": "1", "Content-Type": "application/octet-stream" }, body, signal,
  });
  const result = await res.json();
  if (!res.ok || result.code !== 200) throw new Error(result.message || "资源操作失败");
  return result.data as ResourceStatus;
}
async function refresh() {
  loading.value = true;
  error.value = "";
  try { state.value = await request("status"); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : "读取资源失败"; }
  finally { loading.value = false; }
}
async function manage(action: string, params: Record<string, string>) {
  busy.value = true;
  try { await request(action, params); await refresh(); }
  catch (cause) { error.value = cause instanceof Error ? cause.message : "设置资源失败"; }
  finally { busy.value = false; }
}
async function clearCache(group?: ResourceGroup) {
  if (!await ElMessageBox.confirm("仅清理下载或导入的资源缓存，保留项目、用户素材和已有样音。清理后可能需要重新获取。", "清理缓存", { type: "warning" }).then(() => true, () => false)) return;
  await manage("clear", group ? { group } : {});
}
function selectPack() {
  const file = picker.value?.files?.[0];
  if (picker.value) picker.value.value = "";
  if (file) void transfer(undefined, file);
}
async function copyLink() {
  try {
    await navigator.clipboard.writeText(appProduct.releaseUrl.replace("/latest/download", "/download/v" + import.meta.env.appVersion) + "/" + state.value!.name);
    ElMessage.success("已复制离线包下载链接");
  } catch { ElMessage.error("复制失败，请在对应版本发布页下载同名文件"); }
}
async function transfer(group?: ResourceGroup, file?: File) {
  const current = state.value;
  if (!current || busy.value) return;
  if (file && file.size !== current.size) { error.value = "文件大小不符，请选择与当前版本匹配的完整离线包"; return; }
  busy.value = true;
  error.value = "";
  percent.value = 0;
  controller = new AbortController();
  const { signal } = controller;
  const { entries, name } = current;
  const wanted = (item: ResourceStatus["entries"][number]) => (!group || item.group === group) && (file || item.state === "missing");
  const total = entries.filter(wanted).reduce((n, item) => n + item.length, 0);
  let completed = 0, message = "";
  try {
    for (let first = 0; first < entries.length; first++) {
      const a = entries[first]!;
      if (!wanted(a)) continue;
      let last = first;
      while (last + 1 < entries.length) {
        const next = entries[last + 1]!;
        if (next.group !== a.group || !wanted(next) || next.offset + next.length - a.offset > 12 * 1024 * 1024) break;
        last++;
      }
      const end = entries[last]!.offset + entries[last]!.length;
      progress.value = (file ? "导入" : current.offline ? "提取" : "下载") + groups[a.group];
      await request(file ? "import" : "prepare", { first: String(first), last: String(last), name }, file?.slice(a.offset, end), signal);
      completed += end - a.offset;
      percent.value = Math.round(100 * completed / total);
      first = last;
    }
    ElMessage.success("资源已就绪");
  } catch (cause) {
    message = signal.aborted ? "已取消，已完成的文件会保留" : (cause instanceof Error ? cause.message : "资源获取失败");
  } finally {
    controller = undefined;
    progress.value = "";
    await refresh();
    if (message) error.value = message;
    busy.value = false;
  }
}
onMounted(refresh);
onScopeDispose(() => controller?.abort());
</script>

<style scoped lang="scss">
.resourcePanel {
  min-height: 160px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  strong { color: var(--el-text-color-primary); font-weight: 600; font-size: 14px; }
  p { margin: 5px 0 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.65; }
  .summaryRow, .resourceRow, .progressRow { display: flex; align-items: center; gap: 12px; }
  .summaryRow { justify-content: space-between; flex-wrap: wrap; padding: 12px 0; }
  .resourceList { border: 1px solid var(--el-border-color-lighter); border-radius: 12px; margin: 12px 0 4px; padding: 0 16px; }
  .resourceRow { padding: 14px 0; flex-wrap: wrap; .description { flex: 1; min-width: 156px; } .acquireButton { min-width: 88px; margin-left: 0; } }
  .resourceRow + .resourceRow { border-top: 1px solid var(--el-border-color-lighter); }
  .progressRow { padding-top: 10px; .el-progress { flex: 1; } }
  .offlineBox { background: var(--el-fill-color-light); padding: 16px; border-radius: 12px; margin-top: 12px;
    .packName { overflow-wrap: anywhere; margin: 8px 0 12px; color: var(--el-text-color-regular); } }
}
</style>
