/// <reference types="miniprogram-api-typings" />
import { beforeEach, expect, it, vi } from "vitest";
import type { Family } from "../../Frontend/typings/api";

const api = vi.hoisted(() => vi.fn());
const realtime = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  subscribe: vi.fn(() => vi.fn()),
}));
const state = vi.hoisted(() => ({
  token: "",
  user: { id: "reader" },
  family: null as Family | null,
  invite: "",
  restore: vi.fn(),
  setInvite: vi.fn((code: string) => {
    state.invite = code;
  }),
  select: vi.fn((family: Family | null) => {
    state.family = family;
  }),
}));
vi.mock("../../Frontend/services/session", () => ({ state }));
vi.mock("../../Frontend/services/realtime", () => ({ realtime }));
vi.mock("../../Frontend/services/api", () => ({
  request: api,
  familyRequest: api,
  ApiError: class extends Error {},
}));

type SharedPage = {
  data: { singlePage: boolean; [key: string]: unknown };
  onLoad(query: Record<string, string>): void;
  onShow(): void | Promise<void>;
  resume?(): Promise<void>;
  resuming?: boolean;
  onShareAppMessage(event: unknown): { path: string; imageUrl: string };
  onShareTimeline(): { query: string; imageUrl: string };
  setData(update: Record<string, unknown>): void;
};
type App = {
  sessionReady: boolean;
  onLaunch(options: { scene: number; query: Record<string, string> }): void;
  onShow(options: { scene: number; query: Record<string, string> }): void;
};
let page: SharedPage;
let app: App;
let entry: typeof import("../../Frontend/services/entry").entry;
// Load source modules even when DevTools build output is present beside them.
const entrySource = "../../Frontend/services/entry.ts";
const appSource = "../../Frontend/app.ts";
const storage = new Map<string, unknown>();
const family = (archived = false) =>
  ({ id: "readers-own-family", archived }) as Family;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  api.mockReset();
  storage.clear();
  state.token = "";
  state.family = null;
  state.invite = "";
  vi.stubGlobal("wx", {
    getAppBaseInfo: () => ({ fontSizeSetting: 16 }),
    showShareMenu: vi.fn(),
    reLaunch: vi.fn(),
    redirectTo: vi.fn(),
    navigateTo: vi.fn(),
    switchTab: vi.fn(),
    showToast: vi.fn(),
    getStorageSync: (key: string) => storage.get(key),
  });
  vi.stubGlobal("Page", (definition: SharedPage) => {
    page = definition;
    page.setData = (update) => Object.assign(page.data, update);
  });
  vi.stubGlobal("App", (definition: App) => {
    app = definition;
  });
  ({ entry } = await import(entrySource));
});

async function loadPage(name: string) {
  await import(`../../Frontend/pages/${name}/index.ts`);
}

for (const name of ["login", "home", "records", "stats", "mine"]) {
  it(`SHARE-01 ${name}: 分享输出不继承私有数据与原页面参数`, async () => {
    await loadPage(name);
    Object.assign(page.data, {
      family: { id: "private-family", babyName: "private-baby" },
      date: "2026-09-20",
    });
    const message = page.onShareAppMessage({
      from: "menu",
      target: { dataset: { code: "private-invite" } },
    });
    expect(message).toEqual({
      title: "蜜蜂智囊团｜和家人一起，记下宝宝的每一天",
      path: "/pages/login/index?share=app",
      imageUrl: "/assets/share/friends.png",
    });
    expect(page.onShareTimeline()).toEqual({
      title: "蜜蜂智囊团｜和家人一起，记下宝宝的每一天",
      query: "share=app",
      imageUrl: "/assets/share/timeline.png",
    });
  });

  it(`SHARE-02 ${name}: 朋友圈首帧和再次显示均只展示公开介绍`, async () => {
    entry.enter(1154);
    state.token = "existing-session";
    state.invite = "old-invite";
    await loadPage(name);
    expect(page.data.singlePage).toBe(true);
    page.onLoad({ share: "app", invite: "untrusted-query" });
    await page.onShow();
    await page.onShow();
    expect(page.data.singlePage).toBe(true);
    expect(api).not.toHaveBeenCalled();
    expect(realtime.subscribe).not.toHaveBeenCalled();
    expect(wx.reLaunch).not.toHaveBeenCalled();
    expect(wx.redirectTo).not.toHaveBeenCalled();
    expect(wx.navigateTo).not.toHaveBeenCalled();
    expect(wx.switchTab).not.toHaveBeenCalled();
    expect(wx.showToast).not.toHaveBeenCalled();

    // Same page returns to the full app: scene, not share=app, determines mode.
    entry.enter(1001);
    state.token = "";
    await page.onShow();
    expect(page.data.singlePage).toBe(false);
    expect(wx.showShareMenu).toHaveBeenCalledWith(
      expect.objectContaining({ menus: ["shareAppMessage", "shareTimeline"] }),
    );
    if (name !== "login")
      expect(wx.reLaunch).toHaveBeenCalledWith({ url: "/pages/login/index" });
  });
}

it("SHARE-04: App 在朋友圈中不恢复会话、不处理邀请、不启动轮询", async () => {
  await import(appSource);
  app.onLaunch({ scene: 1154, query: { invite: "ignore-me" } });
  app.onShow({ scene: 1154, query: { invite: "ignore-me" } });
  expect(state.restore).not.toHaveBeenCalled();
  expect(state.setInvite).not.toHaveBeenCalled();
  expect(realtime.start).not.toHaveBeenCalled();
  expect(realtime.stop).toHaveBeenCalled();
  expect(wx.navigateTo).not.toHaveBeenCalled();

  state.invite = "old-invite";
  app.onShow({ scene: 1001, query: { share: "app", invite: "ignore-me" } });
  expect(entry.singlePage).toBe(false);
  expect(state.restore).toHaveBeenCalledTimes(1);
  expect(state.invite).toBe("");
  expect(realtime.start).toHaveBeenCalledTimes(1);
  expect(wx.navigateTo).not.toHaveBeenCalled();
});

it("SHARE-05: 普通分享冷启动和热启动清除旧邀请，保留独立邀请入口", async () => {
  await import(appSource);
  state.invite = "old-invite";
  app.onLaunch({ scene: 1007, query: { share: "app" } });
  expect(state.invite).toBe("");
  app.onShow({ scene: 1007, query: { invite: "new-invite" } });
  expect(state.invite).toBe("new-invite");
  expect(wx.navigateTo).toHaveBeenCalledWith({ url: "/pages/invite/index" });
  app.onShow({ scene: 1007, query: { share: "app" } });
  expect(state.invite).toBe("");
});

it("SHARE-06: 未登录用户打开朋友分享仍须主动同意并登录", async () => {
  await loadPage("login");
  state.invite = "old-invite";
  page.onLoad({ share: "app" });
  await page.onShow();
  expect(page.data.singlePage).toBe(false);
  expect(page.data.agreed).toBe(false);
  expect(state.invite).toBe("");
  expect(api).not.toHaveBeenCalled();
});

it.each([
  {
    name: "已有家庭",
    families: [family()],
    draft: false,
    route: "/pages/home/index",
  },
  {
    name: "无家庭",
    families: [],
    draft: false,
    route: "/pages/mine/family/index",
  },
  {
    name: "仅有归档家庭",
    families: [family(true)],
    draft: false,
    route: "/pages/mine/family/index",
  },
  {
    name: "设置未完成",
    families: [],
    draft: true,
    route: "/pages/setup/index",
  },
])(
  "SHARE-07: 已登录用户$name 使用自己的状态继续",
  async ({ families, draft, route }) => {
    state.token = "reader-session";
    if (draft) storage.set("mifeng.setup.reader", true);
    api.mockResolvedValue({ families });
    await loadPage("login");
    page.onLoad({ share: "app" });
    await page.resume?.();
    expect(api).toHaveBeenCalledWith("/families");
    expect(
      route.includes("home") ? wx.switchTab : wx.redirectTo,
    ).toHaveBeenCalledWith({ url: route });
  },
);
