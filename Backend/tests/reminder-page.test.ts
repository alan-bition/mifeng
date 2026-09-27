import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => vi.fn());
const subscribe = vi.hoisted(() => vi.fn());
vi.mock("../../Frontend/services/api", () => ({ familyRequest: api }));
vi.mock("../../Frontend/services/wechat", () => ({ subscribe }));
vi.mock("../../Frontend/utils/page", () => ({
  style: () => "",
  errorText: (e: Error) => e.message,
}));
interface ReminderPage {
  data: {
    weekdays: number[];
    receivers: string[];
    time: string;
    fields: Record<string, string>;
    busy: boolean;
    error: string;
    subscriptionBusy: boolean;
    subscribed: boolean;
  };
  save(): Promise<void>;
  add(): Promise<void>;
  authorize(): Promise<void>;
  setData(update: Partial<ReminderPage["data"]>): void;
}
let page: ReminderPage;
beforeEach(async () => {
  vi.resetModules();
  api.mockReset();
  subscribe.mockReset();
  vi.stubGlobal("wx", {
    getAppBaseInfo: () => ({ fontSizeSetting: 16 }),
    showToast: vi.fn(),
    showActionSheet: vi
      .fn()
      .mockRejectedValue({ errMsg: "showActionSheet:fail cancel" }),
  });
  vi.stubGlobal("Page", (definition: ReminderPage) => {
    page = definition;
  });
  const modulePath = "../../Frontend/pages/mine/reminders/index.ts";
  await import(modulePath);
  page.setData = (update) => Object.assign(page.data, update);
});
it("REM-01: 缺少星期和成员不提交，时间与填写状态保留", async () => {
  page.data.weekdays = [];
  page.data.receivers = [];
  page.data.time = "10:30";
  await page.save();
  expect(api).not.toHaveBeenCalled();
  expect(page.data.fields).toEqual({
    weekdays: "请至少选择一个星期",
    receivers: "请至少选择一位接收成员",
  });
  expect(page.data.time).toBe("10:30");
  expect(page.data.busy).toBe(false);
});
it("UI-02: 取消新增项目不会成为错误或产生请求", async () => {
  await page.add();
  expect(api).not.toHaveBeenCalled();
  expect(page.data.error).toBe("");
});

it("REM-07: 已授权成员不会重复拉起微信订阅授权", async () => {
  page.data.subscribed = true;
  await page.authorize();
  expect(subscribe).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
});

it("REM-08: 订阅授权处理中忽略重复点击，拒绝时保留可恢复提示", async () => {
  subscribe.mockResolvedValue(false);
  const first = page.authorize();
  const second = page.authorize();
  await Promise.all([first, second]);
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(api).not.toHaveBeenCalled();
  expect(page.data.error).toBe("你暂未开启订阅提醒，可稍后再次尝试");
  expect(page.data.subscriptionBusy).toBe(false);
});
