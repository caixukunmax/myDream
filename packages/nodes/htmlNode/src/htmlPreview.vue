<template>
  <div class="htmlPreview">
    <p v-if="error" class="frameError" role="status">{{ error }}</p>
    <div v-if="recovery" class="frameRecovery"><button @click="reloadKey++">重试交互预览</button><button @click="showStatic">查看静态预览</button></div>
    <iframe v-if="documentUrl && !fallback" :key="documentUrl" ref="frame" :src="documentUrl" sandbox="allow-scripts" referrerpolicy="no-referrer" title="HTML页面预览" />
    <div v-if="fallback" ref="staticView" class="staticPreview" @scroll="staticScrolling"><div v-html="staticHtml" /></div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { WorkspaceFiles } from "@toonflow/nodes-scaffold/runtime";
import type { MediaReference, NavigationItem } from "./artifact";
const props = defineProps<{ html: string; media: MediaReference[]; pageState: unknown; files: WorkspaceFiles }>();
const emit = defineEmits<{ navigation: [items: NavigationItem[]]; active: [id: string]; state: [state: unknown] }>();
const frame = ref<HTMLIFrameElement>();
const documentUrl = ref("");
const error = ref("");
const fallback = ref(false);
const staticHtml = ref("");
const staticView = ref<HTMLElement>();
const recovery = ref(false);
const reloadKey = ref(0);
let renderFrame = () => "";
let readyTimer: ReturnType<typeof setTimeout> | undefined;
let staticNavigation: NavigationItem[] = [];
let channel = "";
let remembered = "";

// 此函数在不具有宿主同源权限的iframe中运行，只交换导航和本页面状态。
function frameBridge(channel: string, initialState: unknown) {
  const send = (kind: string, value: unknown) => parent.postMessage({ channel, kind, value }, "*");
  let state = initialState;
  let headings: HTMLElement[] = [];
  let navigationQueued = false;
  let scrollQueued = false;
  let stateTimer: ReturnType<typeof setTimeout>;
  Object.defineProperty(window, "toonflow", { value: {
    getState: () => structuredClone(state),
    setState: (next: unknown) => {
      const encoded = JSON.stringify(next);
      if (!encoded || encoded.length > 1_000_000) throw new Error("页面状态必须是1MB以内的JSON");
      state = JSON.parse(encoded);
      clearTimeout(stateTimer); stateTimer = setTimeout(() => send("state", state), 250);
    },
  } });
  const reportActive = () => {
    scrollQueued = false;
    const current = headings.filter(item => item.getBoundingClientRect().top <= 140).at(-1) || headings[0];
    if (current) send("active", current.dataset.toonflowNav);
  };
  const collect = () => {
    navigationQueued = false;
    headings = [...document.querySelectorAll<HTMLElement>("h1,h2,h3,[data-nav-label]")].slice(0, 1000);
    const items = headings.map((element, index) => {
      element.dataset.toonflowNav ||= `heading${index}`;
      return { id: element.dataset.toonflowNav, label: (element.dataset.navLabel || element.textContent || "").trim().slice(0, 300) };
    });
    send("navigation", items); reportActive();
  };
  const observe = () => {
    collect();
    new MutationObserver(records => {
      if (navigationQueued || !records.some(record => record.type !== "attributes" || record.attributeName !== "data-toonflow-nav")) return;
      navigationQueued = true; setTimeout(collect, 100);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-nav-label"] });
    document.addEventListener("scroll", () => { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(reportActive); } }, true);
    document.addEventListener("keydown", event => { if (event.key === "Escape") send("escape", null); });
  };
  window.addEventListener("message", event => {
    if (event.source !== parent || event.data?.channel !== channel || event.data?.kind !== "goto") return;
    const target = headings.find(item => item.dataset.toonflowNav === event.data.value);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observe, { once: true }); else observe();
}

watch([() => props.html, () => JSON.stringify(props.media), () => props.files, reloadKey], async (_value, _previous, onCleanup) => {
  channel = crypto.randomUUID();
  const currentChannel = channel;
  error.value = ""; fallback.value = false; recovery.value = false;
  if (readyTimer) clearTimeout(readyTimer);
  let cancelled = false;
  onCleanup(() => { cancelled = true; if (readyTimer) clearTimeout(readyTimer); });
  try {
    const document = new DOMParser().parseFromString(props.html, "text/html");
    document.querySelectorAll("base,meta[http-equiv]").forEach(element => element.remove());
    const issues: string[] = [];
    const pictures = new Map<string, Promise<string>>();
    await Promise.all([...document.querySelectorAll<HTMLImageElement>("img")].map(async element => {
      const reference = props.media.find(item => item.id === element.dataset.mediaId || item.path === element.getAttribute("src"));
      if (!reference) {
        if (!element.getAttribute("src")?.startsWith("data:image/")) { element.removeAttribute("src"); element.alt ||= "请在素材列表添加图片，并用data-media-id引用"; }
        return;
      }
      element.removeAttribute("srcset"); element.removeAttribute("src");
      try {
        const key = `${reference.mimeType}:${reference.path}`;
        if (!pictures.has(key)) pictures.set(key, props.files.read(reference.path).then(bytes => new Promise<string>((resolve, reject) => {
          const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(new Blob([bytes], { type: reference.mimeType }));
        })));
        const url = await pictures.get(key)!;
        if (!cancelled) element.src = url;
      } catch { element.alt = `${reference.label}：图片读取失败`; issues.push(element.alt); }
    }));
    if (cancelled || channel !== currentChannel) return;
    prepareStatic(document);
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
    const bridge = document.createElement("script");
    document.head.prepend(policy, bridge);
    error.value = issues.join("；");
    renderFrame = () => {
      bridge.textContent = `(${frameBridge.toString()})(${JSON.stringify(currentChannel)},${JSON.stringify(props.pageState).replaceAll("<", "\\u003c")});`;
      return `<!doctype html>${document.documentElement.outerHTML}`;
    };
    // 常规HTTP容器可在内置浏览器导航；正文通过握手传入，URL不包含作品内容或工作区凭证。
    const entry = new URL("htmlFrame.html", window.location.href.split("#")[0]);
    entry.hash = channel;
    documentUrl.value = entry.href;
    readyTimer = setTimeout(() => {
      if (cancelled) return;
      recovery.value = true;
      error.value = "HTML交互预览加载超时，可以重试或选择静态预览。";
    }, 15000);
  } catch (cause) { if (!cancelled) error.value = cause instanceof Error ? cause.message : "HTML预览失败"; }
}, { immediate: true });

function receive(event: MessageEvent) {
  if (event.source !== frame.value?.contentWindow || event.data?.channel !== channel) return;
  const { kind, value } = event.data;
  if (kind === "boot") {
    frame.value?.contentWindow?.postMessage({ channel, kind: "render", html: renderFrame() }, "*");
  } else if (kind === "navigation" && Array.isArray(value)) {
    if (readyTimer) clearTimeout(readyTimer);
    fallback.value = false;
    if (recovery.value) error.value = "";
    recovery.value = false;
    const items = value.slice(0, 1000).filter(item => item && typeof item.id === "string" && typeof item.label === "string").map(item => ({ id: item.id.slice(0, 150), label: item.label.slice(0, 300) }));
    emit("navigation", items); if (remembered && items.some(item => item.id === remembered)) goTo(remembered);
  } else if (kind === "active" && typeof value === "string") emit("active", value);
  else if (kind === "state") emit("state", value);
}
function showStatic() {
  fallback.value = true; recovery.value = false;
  error.value = "已切换到静态预览。";
  if (readyTimer) clearTimeout(readyTimer);
  emit("navigation", staticNavigation);
}
function prepareStatic(source: Document) {
  const target = document.createElement("div");
  const tags = new Set(["H1", "H2", "H3", "H4", "P", "DIV", "SECTION", "ARTICLE", "HEADER", "MAIN", "FOOTER", "ASIDE", "NAV", "UL", "OL", "LI", "B", "STRONG", "EM", "I", "SPAN", "PRE", "CODE", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "FIGURE", "FIGCAPTION", "BLOCKQUOTE", "HR", "BR", "IMG"]);
  const skip = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "FORM", "INPUT", "TEXTAREA", "SELECT"]);
  staticNavigation = [];
  const copy = (source: Node, parent: Node) => {
    if (source.nodeType === Node.TEXT_NODE) { parent.appendChild(document.createTextNode(source.textContent || "")); return; }
    if (!(source instanceof HTMLElement) || skip.has(source.tagName)) return;
    const element = document.createElement(tags.has(source.tagName) ? source.tagName.toLowerCase() : "span");
    if (source.tagName === "IMG") {
      const url = source.getAttribute("src") || "";
      if (url.startsWith("data:image/")) element.setAttribute("src", url);
      element.setAttribute("alt", source.getAttribute("alt") || "参考图");
    }
    if (/^H[123]$/.test(source.tagName) || source.hasAttribute("data-nav-label")) {
      const id = `heading${staticNavigation.length}`; element.dataset.staticNav = id;
      staticNavigation.push({ id, label: (source.getAttribute("data-nav-label") || source.textContent || "").trim().slice(0, 300) });
    }
    for (const child of source.childNodes) copy(child, element);
    parent.appendChild(element);
  };
  for (const child of source.body.childNodes) copy(child, target);
  staticHtml.value = target.innerHTML;
}
function staticScrolling() {
  const top = staticView.value?.getBoundingClientRect().top || 0;
  const headings = [...(staticView.value?.querySelectorAll<HTMLElement>("[data-static-nav]") || [])];
  const current = headings.filter(item => item.getBoundingClientRect().top < top + 140).at(-1) || headings[0];
  if (current) emit("active", current.dataset.staticNav!);
}
function goTo(id: string) {
  remembered = id;
  if (fallback.value) [...(staticView.value?.querySelectorAll<HTMLElement>("[data-static-nav]") || [])].find(item => item.dataset.staticNav === id)?.scrollIntoView({ block: "start" });
  else frame.value?.contentWindow?.postMessage({ channel, kind: "goto", value: id }, "*");
}
onMounted(() => window.addEventListener("message", receive));
onBeforeUnmount(() => { window.removeEventListener("message", receive); if (readyTimer) clearTimeout(readyTimer); });
defineExpose({ goTo });
</script>

<style scoped lang="scss">
.htmlPreview {
  height: 100%; display: flex; flex-direction: column; min-width: 0;
  iframe { border: 0; width: 100%; flex: 1; min-height: 0; background: white; }
  .frameError { margin: 0; padding: 8px 16px; background: #fff4e6; color: #965917; font-size: 12px; }
  .frameRecovery { display: flex; gap: 10px; padding: 8px 16px; button { cursor: pointer; border: 1px solid #dce2ed; background: white; border-radius: 5px; padding: 6px 10px; color: #34455d; } }
  .staticPreview { flex: 1; min-height: 0; overflow: auto; padding: 24px; background: white; color: #263142; line-height: 1.8; :deep(img) { max-width: 100%; height: auto; } :deep(p) { white-space: pre-wrap; } :deep(figure) { margin: 12px 0; } :deep(table) { border-collapse: collapse; width: 100%; } :deep(td),:deep(th) { border: 1px solid #dce2ed; padding: 8px; } }
}
</style>
