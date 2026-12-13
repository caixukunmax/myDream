import Electrobun, { BrowserWindow } from "electrobun/main";
import { randomUUID } from "node:crypto";

const home = "https://www.libtv.com/";
const windowOptions = {
  title: "LibTV · 套餐与积分", url: home, sandbox: true,
  navigationRules: JSON.stringify(["^*", home + "*", "https://www.liblib.tv/*"]),
  frame: { width: 1100, height: 760, x: 80, y: 60 },
};

// 交互窗口只负责官方网页登录。每次采样单独加载首页，避免刷新用户正在操作的页面。
let login: BrowserWindow | undefined;
let authorization: BrowserWindow | undefined;
let pending: (() => void) | undefined;
export function closeLibTvAccount() {
  pending?.();
  authorization?.close();
  authorization = undefined;
  login?.close();
  login = undefined;
}

export const libtvAccount = {
  // 授权与积分共用桌面站点会话。授权窗不执行积分脚本，用户在官方页面自行确认。
  authorize(entry: string) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/connect$/.test(entry)) throw new Error("LibTV 授权入口无效");
    const origin = new URL(entry).origin;
    const view = new BrowserWindow({
      ...windowOptions, title: "LibTV · 登录并授权 myDream", url: entry,
      navigationRules: JSON.stringify(["^*", entry, origin + "/callback?*", "https://mcp.liblib.tv/*", home + "*", "https://www.liblib.tv/*"]),
    });
    authorization = view;
    Electrobun.events.once("close-" + view.id, () => { if (authorization === view) authorization = undefined; });
    return () => {
      if (authorization !== view) return;
      authorization = undefined;
      view.close();
    };
  },
  open() {
    if (login) { login.unminimize(); login.show(); login.activate(); return; }
    const current = login = new BrowserWindow(windowOptions);
    Electrobun.events.once("close-" + current.id, () => { if (login === current) login = undefined; });
  },
  read(signal: AbortSignal) {
    signal.throwIfAborted();
    if (pending) throw new Error("正在同步 LibTV 积分");
    const id = randomUUID();
    let stage = "page";
    const view = new BrowserWindow({ ...windowOptions, hidden: true });
    const host = "host-message-" + view.webview.id;
    const close = "close-" + view.id;
    const ready = "dom-ready-" + view.webview.id;
    return new Promise<unknown>((resolve, reject) => {
      function finish(value?: unknown, closed = false) {
        if (pending !== cancel) return;
        pending = undefined;
        clearTimeout(timeout);
        clearInterval(interval);
        signal.removeEventListener("abort", cancel);
        Electrobun.events.off(host, receive);
        Electrobun.events.off(close, onClose);
        Electrobun.events.off(ready, inspect);
        if (value) resolve(value);
        else reject(Object.assign(new Error("LibTV 余额读取未完成"), { stage }));
        if (!closed) setTimeout(() => { try { view.close(); } catch { /* 窗口已关闭 */ } }, 0);
      }
      function cancel() { finish(); }
      function onClose() { finish(undefined, true); }
      function receive(event: { data: { detail: unknown } }) {
        const data = event.data.detail;
        if (!data || typeof data !== "object" || !("id" in data) || data.id !== id) return;
        if ("stage" in data && typeof data.stage === "string") stage = data.stage;
        if ("account" in data) finish(data.account);
      }
      function inspect() {
        try { view.webview.executeJavascript(accountReader(id)); } catch { cancel(); }
      }
      pending = cancel;
      const timeout = setTimeout(cancel, 12000);
      const interval = setInterval(inspect, 650);
      signal.addEventListener("abort", cancel, { once: true });
      Electrobun.events.on(host, receive);
      Electrobun.events.on(close, onClose);
      Electrobun.events.on(ready, inspect);
    });
  },
};

// 仅在官方首页展开头像，读取可见的套餐和四类积分，不读取 Cookie、登录凭据或网页请求。
function accountReader(id: string) {
  return String.raw`(() => {
    if (window !== window.top || !["https://www.libtv.com", "https://www.liblib.tv"].includes(location.origin) || location.pathname !== "/") return;
    const send = data => window.__electrobunSendToHost({ id: ${JSON.stringify(id)}, ...data });
    const visible = el => el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    const page = document.documentElement;
    const progress = stage => {
      if (page.dataset.myDreamStage === stage) return;
      page.dataset.myDreamStage = stage;
      send({ stage });
    };
    const panel = [...document.querySelectorAll('[role="dialog"], [role="menu"]')].find(el => visible(el) && el.innerText.includes("积分余额"));
    if (!panel) {
      const avatar = [...document.querySelectorAll('img[alt="avatar"]')].find(visible);
      if (!avatar) {
        progress("avatar");
        if (document.readyState === "complete" && /注册\s*\/\s*登录/.test(document.body?.innerText || "")) {
          page.dataset.myDreamSignedOut ??= String(performance.now());
          if (performance.now() - Number(page.dataset.myDreamSignedOut) > 2200) send({ stage: "signedOut", account: null });
        }
        return;
      }
      delete page.dataset.myDreamSignedOut;
      const trigger = avatar.closest('[aria-haspopup="dialog"]') || avatar;
      if (trigger.getAttribute("aria-expanded") === "true") return progress("loading");
      progress("panel");
      // 官网页头用悬停展开头像。先等待面板渲染，点击版只在尚未展开时补一次点击。
      const now = performance.now();
      if (!trigger.dataset.myDreamHover || now - Number(trigger.dataset.myDreamHover) >= 3200) {
        trigger.dataset.myDreamHover = String(now);
        const rect = avatar.getBoundingClientRect();
        const point = { clientX: rect.x + rect.width/2, clientY: rect.y + rect.height/2, view: window };
        avatar.dispatchEvent(new PointerEvent("pointerover", { ...point, pointerType: "mouse", bubbles: true }));
        avatar.dispatchEvent(new MouseEvent("mouseover", { ...point, bubbles: true }));
        trigger.dispatchEvent(new PointerEvent("pointerenter", { ...point, pointerType: "mouse" }));
        trigger.dispatchEvent(new MouseEvent("mouseenter", point));
        avatar.dispatchEvent(new MouseEvent("mousemove", { ...point, bubbles: true }));
      } else if (!trigger.dataset.myDreamClicked && now - Number(trigger.dataset.myDreamHover) >= 1200) {
        trigger.dataset.myDreamClicked = "1";
        trigger.click();
      }
      return;
    }
    const text = panel.innerText.replace(/[\u200b-\u200d\ufeff]/g, "");
    const lines = text.split(/\n/).map(x => x.trim()).filter(Boolean);
    const name = [...panel.querySelectorAll("img")].map(img => img.alt.trim()).find(alt => alt && lines[0]?.startsWith(alt));
    if (!name) return progress("name");
    const plan = lines.slice(1, lines.findIndex(x => x.includes("积分余额"))).find(x => /^(免费用户|.{1,16}(会员|会员版|版用户|套餐))$/.test(x) && !/开通|升级|续费|购买/.test(x));
    const read = label => {
      const raw = text.split(label)[1]?.match(/^\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*点/);
      return raw ? Number(raw[1].replaceAll(",", "")) : null;
    };
    const [total, subscription, prepaid, card, free] = ["积分余额","会员订阅积分","通用充值积分","模型卡积分","免费积分"].map(read);
    if ([total, subscription, prepaid, card, free].some(n => !Number.isFinite(n))) return progress("details");
    if (Math.abs(total - subscription - prepaid - card - free) > 0.00001) return progress("sum");
    const account = { name, plan: plan || "套餐未识别", total, subscription, prepaid, card, free,
      personal: lines.includes("创建团队") && !/团队空间|切换团队|团队账户|团队账号/.test(text) };
    const signature = JSON.stringify(account);
    if (panel.dataset.myDreamBalance !== signature) { panel.dataset.myDreamBalance = signature; return progress("stable"); }
    send({ account });
  })()`;
}
