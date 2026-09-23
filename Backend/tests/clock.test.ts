import { it, expect } from "vitest";
import { age, day, startOfDay, weekday } from "../src/lib/clock";
it("PREF-02 STAT-02: 时区不依赖宿主进程，月龄及周一边界正确", () => {
  const previous = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/Los_Angeles", "Asia/Shanghai"]) {
      process.env.TZ = zone;
      expect(day(new Date("2026-09-20T16:00:00Z"))).toBe("2026-09-21");
      expect(weekday("2026-09-21")).toBe(1);
      expect(startOfDay("2026-09-21").toISOString()).toBe(
        "2026-09-20T16:00:00.000Z",
      );
      expect(age("2026-08-01", "2026-09-01")).toBe("1 个月");
      expect(age("2026-08-01", "2026-10-01")).toBe("2 个月");
      expect(age("2026-08-01", "2026-09-21")).toBe("1 个月 20 天");
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
