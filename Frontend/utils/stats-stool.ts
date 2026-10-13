import type { StatsDto } from "../typings/api";

export function stoolView(stats: StatsDto) {
  const stool = stats.stool;
  if (!stool) return { stool: null, stoolBars: [], stoolAmounts: [] };
  const max = Math.max(1, ...stool.days.map((d) => d.count));
  return {
    stool: { ...stool, days: [] },
    stoolRange:
      stats.start === stats.end ? stats.start : `${stats.start}—${stats.end}`,
    stoolAverage: stool.elapsedDays
      ? (stool.totalCount / stool.elapsedDays).toFixed(1)
      : "—",
    stoolAmounts: [
      { label: "多", count: stool.amounts.large, kind: "large" },
      { label: "一般", count: stool.amounts.normal, kind: "normal" },
      { label: "少", count: stool.amounts.small, kind: "small" },
      ...(stool.amounts.unspecified
        ? [
            {
              label: "未填写",
              count: stool.amounts.unspecified,
              kind: "unspecified",
            },
          ]
        : []),
    ],
    stoolBars: stool.days.map((d) => ({
      ...d,
      label: d.date.slice(5).replace("-", "/"),
      isFuture: d.date > stool.asOf,
      size: `${Math.round((d.count / max) * 100)}%`,
    })),
  };
}
