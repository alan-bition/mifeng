import { day } from "./clock";

export function aggregateStool(
  days: Array<{ date: string }>,
  stoolAsOf: string,
  records: Array<{
    type: string;
    occurredAt: Date;
    stoolAmount: string | null;
  }>,
) {
  const stool = {
    asOf: stoolAsOf,
    elapsedDays: days.filter((d) => d.date <= stoolAsOf).length,
    totalCount: 0,
    recordedDays: 0,
    amounts: { large: 0, normal: 0, small: 0, unspecified: 0 },
    days: days.map((d) => ({ date: d.date, count: 0 })),
  };
  const stoolByDate = new Map(stool.days.map((d) => [d.date, d]));
  for (const r of records) {
    if (r.type !== "stool") continue;
    const bucket = stoolByDate.get(day(r.occurredAt));
    if (!bucket) continue;
    bucket.count++;
    stool.totalCount++;
    const key =
      r.stoolAmount === "多"
        ? "large"
        : r.stoolAmount === "一般"
          ? "normal"
          : r.stoolAmount === "少"
            ? "small"
            : "unspecified";
    stool.amounts[key]++;
  }
  stool.recordedDays = stool.days.filter((d) => d.count > 0).length;

  return stool;
}
