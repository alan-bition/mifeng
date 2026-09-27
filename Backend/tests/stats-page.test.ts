import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => vi.fn());
vi.mock("../../Frontend/services/api", () => ({ familyRequest: api }));
vi.mock("../../Frontend/utils/page", () => ({
  style: () => "",
  today: () => "2026-09-21",
  formatTime: (iso: string) => {
    const date = new Date(new Date(iso).getTime() + 8 * 3600000);
    return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)}`;
  },
  errorText: (e: Error) => e.message,
}));
interface StatsPage {
  data: {
    date: string;
    stats: unknown;
    feedingSlots: Array<{
      id: string;
      time: string;
      amountMl: number;
      barWidth: string;
    }>;
    error: string;
  };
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

it("STAT-05: 每日多笔奶粉记录分别显示时间、毫升数和比例条", async () => {
  api.mockResolvedValueOnce({
    total: { formulaMl: 260, formulaCount: 2, breastMinutes: 0 },
    formulaRecords: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        occurredAt: "2026-09-21T00:30:00.000Z",
        amountMl: 140,
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        occurredAt: "2026-09-21T02:30:00.000Z",
        amountMl: 120,
      },
    ],
  });

  await page.refresh();

  expect(page.data.feedingSlots).toEqual([
    {
      id: "11111111-1111-4111-8111-111111111111",
      time: "08:30",
      amountMl: 140,
      barWidth: "100%",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      time: "10:30",
      amountMl: 120,
      barWidth: "86%",
    },
  ]);
});
