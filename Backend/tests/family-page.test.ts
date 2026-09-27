import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
const request = vi.hoisted(() => vi.fn());
vi.mock("../../Frontend/services/api", () => ({
  familyRequest: api,
  request,
}));
vi.mock("../../Frontend/services/session", () => ({
  state: { token: "session", user: { id: "user-1" }, family: null },
}));

type FamilyPage = {
  data: { highlightInviteId: string; error: string };
  refresh(): Promise<void>;
  invite(): Promise<void>;
  onShareAppMessage(event: unknown): { title: string; path: string };
  setData(update: Partial<FamilyPage["data"]>): void;
};

let page: FamilyPage;

beforeEach(async () => {
  vi.resetModules();
  api.mockReset();
  request.mockReset();
  vi.stubGlobal("wx", {
    getAppBaseInfo: () => ({ fontSizeSetting: 16 }),
    showToast: vi.fn(),
  });
  vi.stubGlobal("Page", (definition: FamilyPage) => {
    page = definition;
  });
  const modulePath = "../../Frontend/pages/mine/family/index.ts";
  await import(modulePath);
  page.setData = (update) => Object.assign(page.data, update);
  page.refresh = vi.fn().mockResolvedValue(undefined);
});

it("FAM-07: 生成邀请后突出最新邀请并生成微信分享路径", async () => {
  api.mockResolvedValue({
    id: "invite-1",
    code: "invite-code",
    familyName: "虚构家庭",
    expiresAt: "2026-09-26T00:00:00.000Z",
    status: "pending",
  });

  await page.invite();

  expect(page.data.highlightInviteId).toBe("invite-1");
  expect(page.data.error).toBe("");
  expect(
    page.onShareAppMessage({
      from: "button",
      target: { dataset: { code: "invite-code" } },
    }),
  ).toEqual({
    title: "邀请你一起照护宝宝",
    path: "/pages/invite/index?invite=invite-code",
    imageUrl: "/assets/share/friends.png",
  });
});

it("SHARE-03: 家庭页菜单转发和无邀请码按钮均分享公开入口", () => {
  for (const event of [
    { from: "menu", target: { dataset: { code: "private-invite" } } },
    { from: "button", target: { dataset: {} } },
  ]) {
    expect(page.onShareAppMessage(event)).toEqual({
      title: "蜜蜂智囊团｜和家人一起，记下宝宝的每一天",
      path: "/pages/login/index?share=app",
      imageUrl: "/assets/share/friends.png",
    });
  }
});
