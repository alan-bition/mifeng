import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => vi.fn());
vi.mock("../../Frontend/services/api", () => ({ familyRequest: api }));
vi.mock("../../Frontend/utils/page", () => ({
  style: () => "",
  today: () => "2026-09-21",
  errorText: (e: Error) => e.message,
}));
interface StatsPage {
  data: { date: string; stats: unknown; error: string };
  refreshGeneration: number;
  refresh(): Promise<void>;
  setData(value: Partial<StatsPage["data"]>): void;
}
let page: StatsPage;
beforeEach(async () => {
  vi.resetModules();
  api.mockReset();
  vi.stubGlobal("wx", {
    getAppBaseInfo: () => ({ fontSizeSetting: 16 }),
    nextTick: vi.fn(),
  });
  vi.stubGlobal("Page", (definition: StatsPage) => {
    page = definition;
  });
  const modulePath = "../../Frontend/pages/stats/index.ts";
  await import(modulePath);
  page.setData = (update) => Object.assign(page.data, update);
});
it("STAT-01: 日期切换后旧请求成功或失败均不覆盖新统计", async () => {
  for (const rejected of [false, true]) {
    let resolve!: (value: unknown) => void;
    let reject!: (reason: Error) => void;
    api.mockImplementationOnce(
      () =>
        new Promise((a, b) => {
          resolve = a;
          reject = b;
        }),
    );
    const old = page.refresh();
    page.data.date = "2026-09-22";
    api.mockResolvedValueOnce({ date: "2026-09-22" });
    await page.refresh();
    if (rejected) reject(new Error("过期请求失败"));
    else resolve({ date: "2026-09-21" });
    await old;
    expect(page.data.stats).toEqual({ date: "2026-09-22" });
    expect(page.data.error).toBe("");
  }
});
