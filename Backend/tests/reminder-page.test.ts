import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => vi.fn());
vi.mock("../../Frontend/services/api", () => ({ familyRequest: api }));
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
  };
  save(): Promise<void>;
  add(): Promise<void>;
  setData(update: Partial<ReminderPage["data"]>): void;
}
let page: ReminderPage;
beforeEach(async () => {
  vi.resetModules();
  api.mockReset();
  vi.stubGlobal("wx", {
    getAppBaseInfo: () => ({ fontSizeSetting: 16 }),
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
