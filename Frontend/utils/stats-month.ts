import type { StatsDto } from "../typings/api";

export function shiftMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function monthlyView(stats: StatsDto) {
  const asOf = stats.asOf!;
  const elapsed = stats.days.filter((d) => d.date <= asOf);
  const max = Math.max(1, ...elapsed.map((d) => d.formulaMl));
  return {
    monthAsOf: asOf,
    monthRangeLabel: `${stats.start}—${stats.end}`,
    monthElapsedDays: elapsed.length,
    monthRecordedDays: elapsed.filter((d) => d.formulaCount > 0).length,
    monthAverage: elapsed.length
      ? Math.round(stats.total.formulaMl / elapsed.length)
      : 0,
    monthTotalText: stats.total.formulaMl.toLocaleString("zh-CN"),
    monthlyBars: stats.days.map((d) => ({
      date: d.date,
      dayLabel: `${Number(d.date.slice(8))}日`,
      label: `${Number(d.date.slice(5, 7))}月${Number(d.date.slice(8))}日`,
      formulaMl: d.formulaMl,
      formulaCount: d.formulaCount,
      isFuture: d.date > asOf,
      barWidth: `${Math.round((d.formulaMl / max) * 100)}%`,
    })),
    monthScrollTarget: `month-${asOf}`,
  };
}
