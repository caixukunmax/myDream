<template>
  <div class="providerList">
    <div class="itemList">
      <div v-if="!publicWeb" class="channelSummary">
        <strong>模型渠道</strong>
        <el-text type="info" size="small">停用后保留配置和节点选择，已提交的任务仍可复查。</el-text>
      </div>
      <el-card v-for="item in nativeProviders" :key="item.id" class="providerItem" shadow="never">
        <div class="providerHeader">
          <div class="providerMark"><component :is="channelIcons[item.id]" :size="21" /></div>
          <div class="providerInfo">
            <div class="channelHeading">
              <el-text class="providerName" tag="strong">{{ item.label }}</el-text>
              <channelPresence v-if="visible && enabled(item.id) && item.id !== 'localEngines'" :value="presence[item.id]" />
            </div>
            <el-text size="small" type="info">{{ summary(item) }}</el-text>
          </div>
          <template v-if="item.id === 'localEngines'">
            <localEngineControls v-if="visible" />
          </template>
          <el-button v-else size="small" :aria-expanded="expanded === item.id" @click="expanded = expanded === item.id ? '' : item.id">{{ expanded === item.id ? '收起配置' : '配置与同步' }}</el-button>
          <el-switch :modelValue="enabled(item.id)" :aria-label="'启用' + item.label" :loading="changing === item.id" :disabled="busy" @change="toggle(item.id)" />
        </div>
        <el-alert v-if="item.loadError" :title="item.loadError" type="error" :closable="false" />
        <xyqSettings v-if="item.id === 'xiaoyunque'" v-show="expanded === item.id" :active="visible && expanded === item.id" :monitor="visible && enabled(item.id)" @presence="presence[item.id] = $event" />
        <libtvSettings v-if="item.id === 'libtv'" v-show="expanded === item.id" :expanded="expanded === item.id" :visible="visible" :saving="busy" @presence="presence[item.id] = $event" @modeChange="setLibTvMode" />
        <details v-if="item.models.length" class="channelModels">
          <summary>查看 {{ item.models.length }} 个模型</summary>
          <div v-for="group in groups(item)" :key="group.type" class="modelRow">
            <strong>{{ group.label }}</strong>
            <div><el-tag v-for="model in group.models" :key="model.id" :title="model.id" type="info" size="small" effect="plain">{{ model.label }}</el-tag></div>
          </div>
        </details>
      </el-card>
      <myDreamProviderCard v-if="!appProduct.localOnly || providers.some(item => item.id === 'myDream')" scope="media" :provider="providers.find(item => item.id === 'myDream')">
        <template #actions><providerCostSettings providerId="myDream" providerLabel="云端账号" /></template>
      </myDreamProviderCard>
      <el-card v-for="item in visibleProviders" :key="item.fileName" class="providerItem" shadow="never">
        <div class="providerHeader">
          <div v-if="item.icon" class="providerMark" aria-hidden="true">
            <img class="providerLogo" :src="item.icon" alt="" />
          </div>
          <div class="providerInfo">
            <div class="providerHeading">
              <el-text class="providerName" tag="strong">{{ item.label }}</el-text>
            </div>
            <el-text class="providerId" size="small" type="info" :title="item.fileName">{{ item.fileName }}</el-text>
          </div>
          <el-switch v-if="!publicWeb" :modelValue="enabled(item.id)" :aria-label="'启用' + item.label" :loading="changing === item.id" :disabled="busy" @change="toggle(item.id)" />
        </div>
        <el-alert v-if="item.loadError" :title="item.loadError" type="error" :closable="false" showIcon />
        <div class="providerFooter">
          <div class="providerMeta">
            <el-tag v-if="item.id === 'wxksai' && !publicWeb" size="small" :type="wxksaiConfigured ? 'success' : 'warning'" effect="plain">
              {{ wxksaiConfigured ? "本机已保存 API Key" : "本机待配置 API Key" }}
            </el-tag>
            <el-tag v-if="item.version" size="small" type="info" effect="plain">v{{ item.version }}</el-tag>
            <el-tag v-if="upgradeVersion(item)" size="small" type="warning" effect="plain">可升级至 v{{ upgradeVersion(item) }}</el-tag>
            <el-text size="small" type="info">{{ item.models.length }} 个模型</el-text>
          </div>
          <el-space class="itemActions" wrap>
            <providerCostSettings v-if="!item.loadError" :key="item.id" :providerId="item.id" :providerLabel="item.label" />
            <el-popconfirm v-if="upgradeVersion(item)" title="升级会用新版代码覆盖此供应商，自行修改的代码和模型不会保留，连接配置保留。确定升级？" width="280" confirmButtonText="升级" cancelButtonText="取消" @confirm="upgradeProvider(item)">
              <template #reference><el-button text type="warning" :icon="IconArrowUp" :loading="upgradingFile === item.fileName" :disabled="busy || !item.revision">升级</el-button></template>
            </el-popconfirm>
            <el-button v-if="item.modelsUrl" text :icon="IconDownload" :loading="fetchingFile === item.fileName" :disabled="busy || !!item.loadError || !item.revision" @click="fetchModels(item)">获取模型</el-button>
            <el-button text :icon="IconEdit" :disabled="busy || !!item.loadError" @click="editProvider(item)">{{ item.id === "wxksai" ? "配置 API Key" : "编辑模型" }}</el-button>
            <el-button text :icon="IconCode" :disabled="busy || !item.revision" @click="editProviderCode(item)">编辑代码</el-button>
            <el-popconfirm title="确定删除此供应商及其模型？" confirmButtonText="删除" cancelButtonText="取消" @confirm="deleteProvider(item)">
              <template #reference><el-button text type="danger" :icon="IconTrash" :loading="deletingFile === item.fileName" :disabled="busy || !item.revision">删除</el-button></template>
            </el-popconfirm>
          </el-space>
        </div>
      </el-card>
    </div>
    <div class="providerActions">
      <el-button class="addButton" :icon="IconPlus" @click="openAdd">添加供应商</el-button>
    </div>
    <component :is="mediaProviderDialog" v-model="providerDialogVisible" :provider="editingSourceProvider" @added="saveProviderItem" @saved="saveProviderItem" />
    <component :is="editProviderDialog" v-model="editorVisible" :provider="editingProvider" @saved="saveProviderItem" />
  </div>
</template>

<script setup lang="ts">
import { translate } from "@mydream/i18n/vue";
import axios from "axios";
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, shallowRef, type Component } from "vue";
import { ElMessage } from "element-plus";
import { IconPlus, IconEdit, IconTrash, IconDownload, IconCode, IconArrowUp, IconCpu, IconFeather, IconMovie } from "@tabler/icons-vue";
import type { MediaProvider } from "@mydream/provider-web/types";
import { wxksaiKey } from "@mydream/providers";
import { saveSettings, settings } from "@/stores/settings";
import { appProduct } from "@mydream/server/product";
import { invalidateNodeModels, subscribeNodeModels } from "@mydream/nodes-scaffold/nodeAi";
import channelPresence, { type Presence } from "./channelPresence.vue";
import libtvSettings from "./libtvSettings.vue";
import xyqSettings from "../xiaoyunque/index.vue";
import { channelPatch, libtvChannel, type LibTvMode } from "@/lib/libtvSession";
import { isLibTv, libtvOptions } from "@mydream/node-shared/libtvChannel";
import { getBuiltinSource, useBuiltinUpgrades } from "@/lib/builtinProviders";
import { withTerminalConfirm } from "@/lib/pluginInstallConfirmation";
import myDreamProviderCard from "../../myDreamProviderCard.vue";
import localEngineControls from "@/components/localEngineControls.vue";
import { publicWeb } from "@/stores/multiTenant";
import providerCostSettings from "./providerCostSettings.vue";

withDefaults(defineProps<{ visible?: boolean }>(), { visible: true });
const expanded = defineModel<string>("expanded", { default: "" });
const upgradeVersion = useBuiltinUpgrades("media");
const mediaProviderDialog = shallowRef<Component>();
const editProviderDialog = shallowRef<Component>();
const providers = ref<MediaProvider[]>([]);
const presence = ref<Record<string, Presence>>({});
const channelIcons: Record<string, Component> = { localEngines: IconCpu, xiaoyunque: IconFeather, libtv: IconMovie, libtvMcp: IconMovie };
const nativeProviders = computed(() => {
  if (publicWeb.value) return [];
  const native = providers.value.filter(item => Object.hasOwn(channelIcons, item.id));
  const routes = native.filter(item => isLibTv(item.id));
  if (!routes.length) return native;
  const mode = libtvChannel.value.mode;
  const active = routes.filter(item => mode === "auto" || item.id === (mode === "mcp" ? "libtvMcp" : "libtv"));
  const options = active.flatMap(item => item.models.map(model => ({ model, provider: item.id })));
  const models = libtvOptions(options, item => JSON.stringify([item.model.type, item.model.id]),
    item => Number(item.provider === "libtvMcp")).map(item => item.model);
  const loadError = active.filter(item => item.loadError).map(item => item.label + " · " + item.loadError).join("；");
  return [...native.filter(item => !isLibTv(item.id)), { ...routes[0]!, id: "libtv", label: "LibTV", models, loadError }];
});
const wxksaiConfigured = computed(() => {
  const configs = settings.value.mediaProviderConfigs as Record<string, Record<string, unknown>> | undefined;
  return !!wxksaiKey(configs?.wxksai?.apiKey);
});
const visibleProviders = computed(() => providers.value.filter(item => item.id !== "myDream" && !Object.hasOwn(channelIcons, item.id)));
const changing = ref("");
function groups(item: MediaProvider) {
  return Object.entries({ image: "图片", video: "视频", audio: "音频" }).map(([type, label]) =>
    ({ type, label, models: item.models.filter(model => model.type === type) })).filter(group => group.models.length);
}
function summary(item: MediaProvider) {
  if (!enabled(item.id)) return "已停用";
  if (item.id === "libtv" && libtvChannel.value.mode === "mcp" && !item.models.length) return "登录并同步图片、视频和音频模型";
  if (!item.models.length) return item.id === "localEngines" ? "ComfyUI · Drama3 Studio" : item.id === "xiaoyunque" ? "网页授权或配置 Key，同步图片和视频模型" : "同步图片、视频、音频模型";
  return groups(item).map(group => group.label + " " + group.models.length).join(" · ");
}
function disabledIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(id => typeof id === "string") : [];
}
function enabled(id: string) { return isLibTv(id) ? libtvChannel.value.enabled : !disabledIds(settings.value.disabledMediaProviders).includes(id); }
async function setLibTvMode(mode: LibTvMode) {
  if (busy.value || libtvChannel.value.mode === mode) return;
  changing.value = "libtv";
  try { await saveSettings(current => channelPatch(current, { mode })); }
  catch { ElMessage.error("接入方式保存失败，请稍后重试"); }
  finally { changing.value = ""; }
}
async function toggle(id: string) {
  if (busy.value) return;
  changing.value = id;
  const next = !enabled(id);
  try {
    await saveSettings(current => {
      if (isLibTv(id)) return channelPatch(current, { enabled: next });
      const ids = new Set(disabledIds(current.disabledMediaProviders));
      if (next) ids.delete(id);
      else ids.add(id);
      return { disabledMediaProviders: [...ids] };
    });
  } catch { ElMessage.error("保存渠道状态失败，请重新打开设置后重试"); }
  finally { changing.value = ""; }
}
const providerDialogVisible = ref(false);
const editorVisible = ref(false);
const editingProvider = ref<MediaProvider>();
const editingSourceProvider = ref<MediaProvider>();
const deletingFile = ref("");
const fetchingFile = ref("");
const upgradingFile = ref("");
const busy = computed(() => !!changing.value || !!fetchingFile.value || !!deletingFile.value || !!upgradingFile.value);
let loadRequest = 0;

const unsubscribe = subscribeNodeModels(type => { if (type === "media" && !changing.value) void loadProviders(); });
onMounted(() => {
  void loadProviders();
});
onBeforeUnmount(() => {
  loadRequest++;
  unsubscribe();
});

async function loadProviders() {
  const request = ++loadRequest;
  try {
    const { data } = await axios.get<{ data: MediaProvider[] }>("/api/providers/media/list");
    if (request === loadRequest) providers.value = data.data;
  } catch (error) {
    if (request === loadRequest) ElMessage.error(axios.isAxiosError(error) ? error.response?.data?.message || error.message : "读取媒体供应商失败");
  }
}

function openAdd() {
  mediaProviderDialog.value ??= defineAsyncComponent(() => import("./addCustomProviderDialog.vue"));
  editingSourceProvider.value = undefined;
  providerDialogVisible.value = true;
}

function editProviderCode(provider: MediaProvider) {
  if (provider.id === "myDream" || busy.value || !provider.revision) return;
  openAdd();
  editingSourceProvider.value = provider;
}

function editProvider(provider: MediaProvider) {
  if (provider.id === "myDream" || busy.value || provider.loadError) return;
  editProviderDialog.value ??= defineAsyncComponent(() => import("./editProviderDialog.vue"));
  editingProvider.value = provider;
  editorVisible.value = true;
}

async function fetchModels(provider: MediaProvider) {
  if (provider.id === "myDream" || busy.value || !provider.modelsUrl || !provider.revision || provider.loadError) return;
  fetchingFile.value = provider.fileName;
  try {
    const { data } = await axios.post<{ code: number; data: MediaProvider; message: string }>("/api/providers/media/models", {
      fileName: provider.fileName, revision: provider.revision,
    }, { timeout: 35000 });
    if (data.code !== 200 || !data.data) throw new Error(data.message || "获取模型失败");
    saveProviderItem(data.data);
    invalidateNodeModels("media");
    ElMessage.success("模型列表已更新");
  } catch (error) {
    ElMessage.error(axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "获取模型失败，请重试");
  } finally { fetchingFile.value = ""; }
}

async function upgradeProvider(provider: MediaProvider) {
  if (provider.id === "myDream" || busy.value || !provider.revision || !upgradeVersion(provider)) return;
  upgradingFile.value = provider.fileName;
  try {
    const { source } = await getBuiltinSource<MediaProvider>("media", provider.id);
    // ACT: 沿用「编辑代码」的保存接口，按 revision 防止覆盖其他地方的修改；连接配置在 settings 中，不受影响。
    const response = await withTerminalConfirm(allowTerminal => axios.put<{ code: number; data: MediaProvider; message?: string }>("/api/providers/media/save", {
      fileName: provider.fileName, revision: provider.revision, source, allowTerminal,
    }, { headers: { "x-mydream-workspace": "1" } }));
    if (!response) return;
    const { data } = response;
    if (data.code !== 200 || !data.data) throw new Error(data.message || "升级失败，请重试");
    saveProviderItem(data.data);
    invalidateNodeModels("media");
    ElMessage.success(`${data.data.label}已更新`);
  } catch (error) {
    ElMessage.error(axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "升级失败，请重试");
  } finally { upgradingFile.value = ""; }
}

async function deleteProvider(provider: MediaProvider) {
  if (provider.id === "myDream" || busy.value || !provider.revision) return;
  deletingFile.value = provider.fileName;
  let deleted = false;
  try {
    await axios.delete("/api/providers/media/delete", { data: { fileName: provider.fileName, revision: provider.revision } });
    deleted = true;
    loadRequest++;
    invalidateNodeModels("media");
    providers.value = providers.value.filter(item => item.fileName !== provider.fileName);
    await saveSettings(settings => {
      const configs = settings.mediaProviderConfigs;
      if (!configs || typeof configs !== "object" || Array.isArray(configs) || !Object.hasOwn(configs, provider.id)) return;
      const current = { ...configs } as Record<string, unknown>;
      delete current[provider.id];
      return { mediaProviderConfigs: current };
    });
  } catch (error) {
    const message = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : translate("删除失败，请重试");
    ElMessage.error(deleted ? `供应商已删除，但相关连接配置清理失败：${message}` : message);
  } finally { deletingFile.value = ""; }
}

function saveProviderItem(provider: MediaProvider) {
  loadRequest++;
  const index = providers.value.findIndex(item => item.fileName === provider.fileName);
  if (index < 0) providers.value.push(provider);
  else providers.value.splice(index, 1, provider);
}
</script>

<style lang="scss" scoped src="../../providerList.scss"></style>

<style scoped lang="scss">
.channelSummary { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 14px; margin-bottom: 14px; }
.providerMark { color: var(--el-text-color-regular); }
.channelHeading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
  .providerName { flex: none; }
  @media (max-width: 760px) { flex-wrap: wrap; gap: 2px 8px; }
}
.channelModels {
  margin-top: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  summary { cursor: pointer; }
  .modelRow { display: grid; grid-template-columns: 40px 1fr; margin-top: 10px; line-height: 20px; }
  .modelRow > div { display: flex; flex-wrap: wrap; gap: 5px; }
}
</style>
