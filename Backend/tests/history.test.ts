import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => vi.fn());
vi.mock("../../Frontend/services/api", () => ({ familyRequest: api }));
vi.mock("../../Frontend/utils/page", () => ({
  style: () => "",
  errorText: (e: Error) => e.message,
}));
interface HistoryPage {
  data: {
    records: { id: string }[];
    nextCursor: string | null;
    filter: string;
    loadingMore: boolean;
    error: string;
  };
  visiblePages: number;
  loadGeneration: number;
  refresh(): Promise<void>;
  more(): Promise<void>;
  setData(value: Partial<HistoryPage["data"]>): void;
}
let page: HistoryPage;
beforeEach(async () => {
  vi.resetModules();
  api.mockReset();
  vi.stubGlobal("wx", { getAppBaseInfo: () => ({ fontSizeSetting: 16 }) });
  vi.stubGlobal("Page", (definition: HistoryPage) => {
    page = definition;
  });
  const modulePath = "../../Frontend/pages/records/index.ts";
  await import(modulePath);
  page.setData = (update) => Object.assign(page.data, update);
});
it("REC-02 FAM-08: 加载多页历史后协同刷新保留已加载范围并更新记录", async () => {
  let updated = false;
  api.mockImplementation(async (path: string) => {
    if (path === "/timers") return [];
    return path.includes("cursor=")
      ? { records: [{ id: "older" }], nextCursor: null }
      : { records: [{ id: updated ? "new" : "first" }], nextCursor: "first" };
  });
  await page.refresh();
  await page.more();
  expect(page.data.records.map((r) => r.id)).toEqual(["first", "older"]);
  updated = true;
  await page.refresh();
  expect(page.data.records.map((r) => r.id)).toEqual(["new", "older"]);
  expect(page.data.nextCursor).toBeNull();
});
it("REC-02: 切换筛选时迟到响应不覆盖新筛选结果", async () => {
  let release!: (value: unknown) => void;
  api.mockImplementation((path: string) => {
    if (path === "/timers") return Promise.resolve([]);
    if (path.includes("type=stool"))
      return Promise.resolve({ records: [{ id: "stool" }], nextCursor: null });
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  const stale = page.refresh();
  page.data.filter = "stool";
  await page.refresh();
  release({ records: [{ id: "formula" }], nextCursor: null });
  await stale;
  expect(page.data.records).toEqual([{ id: "stool" }]);
});
it("SAFE-01 REC-02: 加载更多失败保留列表，恢复后重新加载且不重复追加", async () => {
  let offline = false;
  api.mockImplementation(async (path: string) => {
    if (path === "/timers") return [];
    if (path.includes("cursor=")) {
      if (offline) throw new Error("网络连接中断");
      return { records: [{ id: "older" }], nextCursor: null };
    }
    return { records: [{ id: "first" }], nextCursor: "first" };
  });
  await page.refresh();
  offline = true;
  await page.more();
  expect(page.data.records).toEqual([{ id: "first" }]);
  expect(page.data.error).toBe("网络连接中断");
  expect(page.data.loadingMore).toBe(false);
  offline = false;
  await page.refresh();
  expect(page.data.records.map((r) => r.id)).toEqual(["first", "older"]);
  expect(page.data.error).toBe("");
});
