import { appProduct } from "@mydream/server/product";
import axios from "axios";
import { normalizeLocale } from "@mydream/i18n";
import { computed, nextTick, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { getNodeModelKey, invalidateNodeModels, readNodeModels, subscribeNodeModels } from "@mydream/nodes-scaffold/nodeAi";
import { canvasShortcutFields, defaultCanvasShortcuts, getShortcutBindings, isShortcutAllowed, normalizeShortcut, type CanvasShortcuts } from "@/lib/canvasShortcuts";
import { resolveArrangeSpacing, resolveCanvasLayout } from "@/lib/canvasLayouts";
import { normalizeNodeMenu, type StoredNodeMenuItem } from "@mydream/server/nodeMenu";
import { nodeToolPermissionsSchema } from "@mydream/tool-canvas/runtime";
import type { ReasoningEfforts, ThinkingLevel } from "@mydream/server/modelReasoning";
import type { ProviderSources } from "@mydream/server/channel";
import http from "@/lib/http";
import { deviceSettings, loadProjectFile, loadProjectFiles, saveProjectFiles } from "./projectFiles";
import { currentUser, publicWeb } from "@/stores/multiTenant";
import "element-plus/es/components/message/style/css";

export const settings = ref<Record<string, unknown>>({});
export const agentNodeToolPermissions = computed(() => nodeToolPermissionsSchema.parse(settings.value.agentNodeTools ?? {}));
// ACT: 页面在 loadSettings 完成后才挂载，加载标记仅保留在设置初始化与自动保存内部。
let settingsReady = false;
let saveQueue = Promise.resolve();
let applyingSettings = false;
let multiTenantVersion = 0;
let settingsRevision: number | undefined;

export const multiTenantEnabled = computed(() => !appProduct.localOnly && settings.value.multiTenantEnabled === true);

export function applyMultiTenantEnabled(enabled: boolean) {
  multiTenantVersion++;
  if (settings.value.multiTenantEnabled === enabled) return;
  const previous = applyingSettings;
  applyingSettings = true;
  try { settings.value = { ...settings.value, multiTenantEnabled: enabled }; }
  finally { applyingSettings = previous; }
}

export const settingsStorage = {
  getItem(key: string) {
    const stores = settings.value.stores as Record<string, unknown> | undefined;
    if (stores && Object.hasOwn(stores, key)) return JSON.stringify(stores[key]);
    if (publicWeb.value) return null;
    // ACT: 只迁移当前来源可读取的旧缓存，保留原值；不同端口的 localStorage 不能互读。
    const value = localStorage.getItem(key);
    if (value !== null) settingsStorage.setItem(key, value);
    return value;
  },
  setItem(key: string, value: string) {
    settings.value.stores = { ...(settings.value.stores as Record<string, unknown> | undefined), [key]: JSON.parse(value) };
  },
};

export const defaultUiSettings = { theme: "dark", language: "system", primaryColor: "#409eff", fontScale: 100, mobileScale: 75, radius: 8, startupAnimation: true };
export const uiSettings = computed(() => {
  const raw = settings.value.ui;
  const ui = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  return {
    language: normalizeLocale(ui.language) ?? "system" as const,
    theme: ui.theme === "light" || ui.theme === "dark" || ui.theme === "system" ? ui.theme : defaultUiSettings.theme,
    primaryColor: typeof ui.primaryColor === "string" && /^#[\da-f]{6}$/i.test(ui.primaryColor) ? ui.primaryColor : defaultUiSettings.primaryColor,
    fontScale: typeof ui.fontScale === "number" && Number.isFinite(ui.fontScale) ? Math.min(125, Math.max(85, ui.fontScale)) : defaultUiSettings.fontScale,
    mobileScale: typeof ui.mobileScale === "number" && Number.isFinite(ui.mobileScale) ? Math.min(100, Math.max(50, ui.mobileScale)) : defaultUiSettings.mobileScale,
    radius: typeof ui.radius === "number" && Number.isFinite(ui.radius) ? Math.min(16, Math.max(0, ui.radius)) : defaultUiSettings.radius,
    startupAnimation: ui.startupAnimation !== false,
  };
});

export function updateUiSettings(patch: Partial<typeof defaultUiSettings>) {
  const current = settings.value.ui;
  settings.value = { ...settings.value, ui: { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}), ...patch } };
}

export const generalSettings = computed(() => {
  const raw = settings.value.general;
  const general = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const shortcuts = general.canvasShortcuts && typeof general.canvasShortcuts === "object" && !Array.isArray(general.canvasShortcuts)
    ? general.canvasShortcuts as Record<string, unknown> : {};
  const savedBindings = new Map(canvasShortcutFields.flatMap(field => {
    const value = shortcuts[field.id];
    const binding = typeof value === "string" ? normalizeShortcut(value) : undefined;
    return binding !== undefined && isShortcutAllowed(field, binding) ? [[field.id, binding] as const] : [];
  }));
  return {
    nodeMenu: normalizeNodeMenu(general.nodeMenu),
    agentNotificationsEnabled: general.agentNotificationsEnabled !== false,
    assetFoldersExpanded: general.assetFoldersExpanded === true,
    canvasLayoutMode: resolveCanvasLayout(general.canvasLayoutMode),
    canvasArrangeSpacing: resolveArrangeSpacing(general.canvasArrangeSpacing),
    canvasCompositingEnabled: general.canvasCompositingEnabled === true,
    canvasEdgeAnimationEnabled: general.canvasEdgeAnimationEnabled !== false,
    canvasEdgeColorMode: general.canvasEdgeColorMode === "none" || general.canvasEdgeColorMode === "custom" ? general.canvasEdgeColorMode : "theme",
    canvasEdgeColor: typeof general.canvasEdgeColor === "string" && /^#[\da-f]{6}$/i.test(general.canvasEdgeColor) ? general.canvasEdgeColor : defaultUiSettings.primaryColor,
    canvasShortcuts: Object.fromEntries(canvasShortcutFields.map(field => {
      if (savedBindings.has(field.id)) return [field.id, savedBindings.get(field.id)];
      const available = getShortcutBindings(defaultCanvasShortcuts[field.id]).filter(binding =>
        !canvasShortcutFields.some(other => other.gesture === field.gesture
          && getShortcutBindings(savedBindings.get(other.id) ?? "").includes(binding)));
      return [field.id, available.join(" / ")];
    })) as CanvasShortcuts,
  };
});

export function updateGeneralSettings(patch: Omit<Partial<typeof generalSettings.value>, "nodeMenu"> & { nodeMenu?: StoredNodeMenuItem[] }) {
  const current = settings.value.general;
  settings.value = { ...settings.value, general: { ...(current && typeof current === "object" && !Array.isArray(current) ? current : {}), ...patch } };
}

type MediaCostReminder = { remindersEnabled: boolean; reminderAmount: number };

export function saveArrangeSpacing(value: typeof generalSettings.value.canvasArrangeSpacing) {
  const canvasArrangeSpacing = resolveArrangeSpacing(value);
  return saveSettings(current => ({
    general: { ...(isSettingsRecord(current.general) ? current.general : {}), canvasArrangeSpacing },
  }));
}

function isSettingsRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function getMediaCostReminder(providerId?: string): MediaCostReminder {
  const reminders = settings.value.mediaCostReminders;
  const saved = providerId !== undefined && isSettingsRecord(reminders) && Object.hasOwn(reminders, providerId) ? reminders[providerId] : undefined;
  const preference = isSettingsRecord(saved) ? saved : {};
  const amount = preference.reminderAmount;
  return {
    remindersEnabled: preference.remindersEnabled !== false,
    reminderAmount: typeof amount === "number" && Number.isFinite(amount) && amount >= 0 ? amount : 30,
  };
}

export async function saveMediaCostReminder(providerId: string, preference: MediaCostReminder) {
  if (typeof providerId !== "string" || !providerId.trim()) throw new Error("供应商 ID 无效");
  if (!preference || typeof preference.remindersEnabled !== "boolean" || !Number.isFinite(preference.reminderAmount) || preference.reminderAmount < 0) {
    throw new Error("当前供应商配置格式无效");
  }
  const { remindersEnabled, reminderAmount } = preference;
  await saveSettings(current => {
    const reminders = current.mediaCostReminders;
    if (reminders !== undefined && !isSettingsRecord(reminders)) throw new Error("媒体供应商配置格式无效");
    const saved = reminders && Object.hasOwn(reminders, providerId) ? reminders[providerId] : undefined;
    if (isSettingsRecord(saved) && saved.remindersEnabled === remindersEnabled && saved.reminderAmount === reminderAmount) return;
    return { mediaCostReminders: { ...reminders, [providerId]: { remindersEnabled, reminderAmount } } };
  });
}

export const privacySettings = computed(() => {
  const raw = settings.value.privacy;
  const privacy = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  return {
    dataCollectionEnabled: privacy.dataCollectionEnabled !== false,
    anonymousId: typeof privacy.anonymousId === "string" ? privacy.anonymousId : "",
  };
});

export type CustomProviderModel = { id: string; label: string; contextWindow?: number; maxOutputTokens?: number; reasoningEfforts?: ReasoningEfforts };
export type CustomProvider = { id: string; label: string; icon?: string; version?: string; apiUrl: string; apiKey: string; headers?: Record<string, string>; protocol: string; models: CustomProviderModel[] };
export const myDreamAccountToken = computed(() => {
  const account = settings.value.myDreamAccount as { token?: unknown } | null | undefined;
  return typeof account?.token === "string" ? account.token.trim() : "";
});
export const customProviders = computed<CustomProvider[]>(() => {
  const providers = Array.isArray(settings.value.customProviders) ? [...settings.value.customProviders] : [];
  const accountProvider = settings.value.myDreamProvider as CustomProvider | null | undefined;
  if (myDreamAccountToken.value && (accountProvider?.id === "myDream" || accountProvider?.id === "mydream")) providers.unshift(accountProvider);
  return providers.filter((item): item is CustomProvider => !!item && typeof item.id === "string" && typeof item.label === "string" && Array.isArray(item.models)
    && item.models.every((model: CustomProviderModel) => !!model && typeof model.id === "string" && typeof model.label === "string"));
});

export const myDreamProviderLoading = ref(false);
export const myDreamProviderError = ref("");
let providerRequest: AbortController | undefined;

export async function refreshMyDreamProvider() {
  providerRequest?.abort();
  myDreamProviderError.value = "";
  myDreamProviderLoading.value = false;
  const token = myDreamAccountToken.value;
  if (multiTenantEnabled.value || !token) { providerRequest = undefined; return; }
  const request = new AbortController();
  providerRequest = request;
  myDreamProviderLoading.value = true;
  try {
    const sources = await http<ProviderSources>({
      method: "GET", url: "/api/channel/provider/getSource", signal: request.signal,
      headers: { Authorization: `Bearer ${token}` },
    });
    request.signal.throwIfAborted();
    const { data } = await axios.post<{ code: number; data: { provider: CustomProvider }; message?: string }>(
      "/api/providers/account/install", { sources, token },
      { signal: request.signal, headers: { "x-mydream-workspace": "1", Authorization: `Bearer ${token}` }, timeout: 45000 },
    );
    if (data.code !== 200 || data.data?.provider?.id !== "myDream") throw new Error(data.message || "安装账号供应商失败");
    await saveSettings(() => request.signal.aborted || multiTenantEnabled.value || myDreamAccountToken.value !== token
      ? undefined : { myDreamProvider: data.data.provider }, request.signal);
  } catch (error) {
    if (!request.signal.aborted && !multiTenantEnabled.value && myDreamAccountToken.value === token) {
      myDreamProviderError.value = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message || "安装账号供应商失败，请刷新重试"
        : error instanceof Error ? error.message : "安装账号供应商失败，请刷新重试";
    }
  } finally {
    if (providerRequest === request) { providerRequest = undefined; myDreamProviderLoading.value = false; }
  }
}

type ResolvedAiModel = { providerId: string; providerLabel: string; modelId: string; routeId?: string; label: string; contextWindow: number; reasoningLevels: ThinkingLevel[] };
const availableModels = ref<ResolvedAiModel[]>([]);
export const modelChoices = computed(() => availableModels.value.map(model => ({ ...model, value: getNodeModelKey(model) })));

function applyModelReasoning(models: ResolvedAiModel[]) {
  availableModels.value = models;
}

export async function refreshModelChoices(fresh = false, signal?: AbortSignal) {
  const version = multiTenantVersion;
  const models = await readNodeModels<ResolvedAiModel>("language", signal, fresh);
  if (version === multiTenantVersion) applyModelReasoning(models);
}

subscribeNodeModels(type => {
  if (type !== "language" || !settingsReady) return;
  void refreshModelChoices().catch(error => { ElMessage.error(error instanceof Error ? error.message : "读取模型推理等级失败"); });
});

export async function loadSettings() {
  if (settingsReady) return;
  const { data, headers } = await axios.get("/api/settings/get", { headers: { "Cache-Control": "no-cache", "x-mydream-workspace": "1" } });
  if (settingsReady) return;
  if (data.code !== 200 || !data.data || typeof data.data !== "object" || Array.isArray(data.data)) {
    throw new Error("读取设置失败");
  }
  await loadProjectFiles(data.data);
  settings.value = data.data;
  settingsRevision = headers["x-mydream-settings-revision"] === undefined ? undefined : Number(headers["x-mydream-settings-revision"]);
  await refreshModelChoices();
  // 等初始化引发的监听执行完，再允许自动保存。
  await nextTick();
  settingsReady = true;
  void refreshMyDreamProvider();
}

export async function prepareProject(directory: string) {
  await flushProjectFiles();
  const stores = JSON.parse(JSON.stringify(settings.value.stores ?? {}));
  const data = await loadProjectFile(directory, stores);
  if (!data) return;
  applyingSettings = true;
  try {
    const key = "myDream:documentLayout:" + directory;
    const current = { ...(settings.value.stores as Record<string, unknown>), assetShelf: stores.assetShelf } as Record<string, unknown>;
    if (stores[key]) current[key] = stores[key];
    else delete current[key];
    settings.value.stores = current;
  } finally { applyingSettings = false; }
  return data;
}

export async function flushProjectFiles() {
  await nextTick();
  const saving = saveQueue.then(() => saveProjectFiles(settings.value));
  saveQueue = saving.catch(() => {});
  await saving;
}

// 配置表单只替换正在编辑的那一项。普通自动保存不能把其他窗口的密钥改回旧值。
function mediaChanges(patch?: Record<string, unknown>) {
  if (!patch || !Object.hasOwn(patch, "mediaProviderConfigs")) return {};
  const previous = (settings.value.mediaProviderConfigs ?? {}) as Record<string, unknown>;
  const next = patch.mediaProviderConfigs;
  if (!next || typeof next !== "object" || Array.isArray(next)) throw new Error("媒体供应商配置格式无效");
  const changes: Record<string, { apiKey?: unknown } | null> = Object.create(null);
  for (const [id, config] of Object.entries(next)) {
    if (config === previous[id]) continue;
    if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("媒体供应商配置格式无效");
    changes[id] = config;
  }
  for (const id of Object.keys(previous)) if (!Object.hasOwn(next, id)) changes[id] = null;
  return changes;
}

export function saveSettings(update?: (current: Record<string, unknown>) => Record<string, unknown> | undefined, signal?: AbortSignal) {
  // ACT: 队列内读取最新配置再计算变更，确认成功后发布；仅协调当前页面的保存。
  const saving = saveQueue.then(async () => {
    signal?.throwIfAborted();
    const patch = update?.(settings.value);
    if (update && !patch) return false;
    const mediaProviderChanges = appProduct.localOnly && !publicWeb.value ? mediaChanges(patch) : undefined;
    const requestedSettings = { ...settings.value, ...patch };
    await saveProjectFiles(requestedSettings);
    const requestedMultiTenantVersion = multiTenantVersion;
    const providerFields = ["customProviders", "mediaProviderConfigs", "myDreamProvider"] as const;
    const requestedProviders = providerFields.map(field => JSON.stringify(requestedSettings[field]));
    const requestedNodeMenu = JSON.stringify(((patch?.general ?? settings.value.general) as { nodeMenu?: unknown } | undefined)?.nodeMenu);
    const snapshot = { ...deviceSettings(requestedSettings) };
    if (mediaProviderChanges) delete snapshot.mediaProviderConfigs;
    const { data, headers } = await axios.put<{ code: number; data: { customProviders?: CustomProvider[]; mediaProviderConfigs?: Record<string, unknown>; myDreamProvider?: CustomProvider | null; nodeMenu?: StoredNodeMenuItem[] | null; aiModels?: ResolvedAiModel[]; multiTenantEnabled?: boolean } | null }>(
      "/api/settings/save", { settings: snapshot, mediaProviderChanges, ...(settingsRevision === undefined ? {} : { expectedRevision: settingsRevision }) }, { signal, headers: { "x-mydream-workspace": "1" } },
    );
    signal?.throwIfAborted();
    if (data.code !== 200) throw new Error("保存设置失败");
    if (headers["x-mydream-settings-revision"] !== undefined) settingsRevision = Number(headers["x-mydream-settings-revision"]);
    if (typeof data.data?.multiTenantEnabled === "boolean" && requestedMultiTenantVersion === multiTenantVersion) {
      applyMultiTenantEnabled(data.data.multiTenantEnabled);
    }
    if (mediaProviderChanges) {
      for (const [id, value] of Object.entries(mediaProviderChanges)) {
        const saved = data.data?.mediaProviderConfigs?.[id] as { apiKey?: unknown } | undefined;
        if (value === null ? saved !== undefined : !saved || saved.apiKey !== value.apiKey) {
          throw new Error("媒体渠道配置保存后未能读回，请重试");
        }
      }
    }
    const savedPatch = { ...patch };
    delete savedPatch.multiTenantEnabled;
    providerFields.forEach((field, index) => {
      const value = data.data?.[field];
      const current = JSON.stringify(settings.value[field]);
      const changed = Object.hasOwn(savedPatch, field);
      if (value !== undefined && (changed || current === requestedProviders[index])
        && JSON.stringify(changed ? savedPatch[field] : settings.value[field]) !== JSON.stringify(value)) savedPatch[field] = value;
    });
    if (Object.keys(savedPatch).length) {
      applyingSettings = true;
      try { settings.value = { ...settings.value, ...savedPatch }; }
      finally { applyingSettings = false; }
    }
    if (data.data && Object.hasOwn(data.data, "nodeMenu")
      && requestedNodeMenu === JSON.stringify((settings.value.general as { nodeMenu?: unknown } | undefined)?.nodeMenu)
      && requestedNodeMenu !== JSON.stringify(data.data.nodeMenu ?? undefined)) {
      applyingSettings = true;
      try {
        const general = { ...(settings.value.general as Record<string, unknown> | undefined) };
        if (data.data.nodeMenu?.length) general.nodeMenu = data.data.nodeMenu;
        else delete general.nodeMenu;
        settings.value = { ...settings.value, general };
      } finally { applyingSettings = false; }
    }
    const accountChanged = Object.hasOwn(savedPatch, "myDreamProvider") || Object.hasOwn(savedPatch, "myDreamAccount");
    if (accountChanged || Object.hasOwn(savedPatch, "customProviders")) invalidateNodeModels("language");
    if (accountChanged || Object.hasOwn(savedPatch, "disabledMediaProviders")) invalidateNodeModels("media");
    if (accountChanged || Object.hasOwn(savedPatch, "mediaProviderConfigs")) {
      window.dispatchEvent(new Event("myDream:provider-config-changed"));
    }
    return true;
  });
  saveQueue = saving.then(() => {}, () => {});
  return saving;
}

watch(settings, () => {
  if (!settingsReady || applyingSettings) return;
  void saveSettings().catch(error => {
    ElMessage.error(axios.isAxiosError(error) && error.response?.status === 409
      ? "设置已更新，请重新读取后保存" : "设置保存失败，请稍后重试");
  });
}, { deep: true, flush: "sync" });

watch([() => settings.value.myDreamAccount, multiTenantEnabled], () => {
  if (settingsReady) void refreshMyDreamProvider();
}, { flush: "sync" });
