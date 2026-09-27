import { entry } from "../../services/entry";
import { preparePublicShare, publicShareHandlers } from "../../services/share";
import { colors } from "../../tokens/colors";
import { familyRequest } from "../../services/api";
import { state } from "../../services/session";
import { realtime } from "../../services/realtime";
import {
  guard,
  style,
  today,
  errorText,
  formatTime,
  value,
  go,
  type Event,
} from "../../utils/page";
import type { Family, InsightDto, StatsDto } from "../../typings/api";

const INSIGHT_CACHE_TTL = 30_000;
const insightCache = new Map<string, { at: number; value: InsightDto }>();
let insightInFlight: { key: string; promise: Promise<void> } | null = null;

function insightKey(babyId: string, date: string, window: string) {
  return `${babyId}:${date}:${window}`;
}

function insightView(insight: InsightDto) {
  const percentText = (v: number | null) =>
    v === null ? "暂无可比数据" : `${Math.abs(v)}%${v >= 0 ? "增加" : "减少"}`;
  const maxDaily = Math.max(...insight.daily.map((item) => item.formulaMl), 1);
  return {
    insight,
    insightPeriods: insight.rhythm.periods,
    insightDaily: insight.daily.map((item) => ({
      date: item.date.slice(5),
      formulaMl: item.formulaMl,
      formulaCount: item.formulaCount,
      breastMinutes: Math.round(item.breastMinutes),
      barWidth: `${Math.max(4, Math.round((item.formulaMl / maxDaily) * 100))}%`,
    })),
    intervalText:
      insight.rhythm.averageIntervalMinutes === null
        ? "暂无"
        : `${insight.rhythm.averageIntervalMinutes} 分钟`,
    medianText:
      insight.rhythm.medianFormulaMl === null
        ? "暂无"
        : `${insight.rhythm.medianFormulaMl} 毫升`,
    formulaDeltaText: percentText(insight.comparison.formulaMlDeltaPercent),
    countDeltaText: percentText(insight.comparison.formulaCountDeltaPercent),
    dailyAverageText: `${insight.activeDays ? Math.round(insight.totals.formulaMl / insight.activeDays) : 0} 毫升`,
  };
}

Page({
  ...publicShareHandlers,
  onLoad() {
    this.setData({ singlePage: entry.singlePage });
  },
  data: {
    singlePage: true,
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    stats: null as StatsDto | null,
    insight: null as InsightDto | null,
    insightWindow: "7",
    insightWindows: [
      { value: "7", label: "近 7 天" },
      { value: "30", label: "近 30 天" },
    ],
    insightLoading: false,
    insightError: "",
    insightPeriods: [] as Array<{ period: string; count: number }>,
    insightDaily: [] as Array<{
      date: string;
      formulaMl: number;
      formulaCount: number;
      breastMinutes: number;
      barWidth: string;
    }>,
    intervalText: "暂无",
    medianText: "暂无",
    formulaDeltaText: "暂无可比数据",
    countDeltaText: "暂无可比数据",
    dailyAverageText: "0 毫升",
    feedingSlots: [] as Array<{
      id: string;
      time: string;
      amountMl: number;
      barWidth: string;
    }>,
    breastMinutesDisplay: 0,
    date: today(),
    period: "day",
    periods: [
      { value: "day", label: "每日" },
      { value: "week", label: "每周" },
    ],
    mode: "formula_only",
    modes: [
      { value: "formula_only", label: "仅奶粉" },
      { value: "formula_plus_breast", label: "奶粉＋亲喂" },
    ],
    archived: false,
    stateBabyArchived: false,
    babies: [] as Family["babies"],
    currentBabyId: "",
    error: "",
    uiStyle: style(),
  },
  unsubscribe: null as (() => void) | null,
  refreshGeneration: 0,
  insightGeneration: 0,
  chartSignature: "",
  async onShow() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!preparePublicShare(this)) return;
    if (!(await guard())) return;
    this.setData({
      stats: null,
      insight: null,
      feedingSlots: [],
      mode: state.family?.mode ?? "formula_only",
      archived: !!state.family?.archived,
      stateBabyArchived: !!state.baby?.archived,
      babies: state.family?.babies ?? [],
      currentBabyId: state.baby?.id ?? "",
    });
    this.unsubscribe = realtime.subscribe(() => this.refresh());
    void this.refreshInsights();
  },
  onHide() {
    this.refreshGeneration++;
    this.insightGeneration++;
    this.unsubscribe?.();
  },
  onUnload() {
    this.refreshGeneration++;
    this.insightGeneration++;
    this.unsubscribe?.();
  },
  async refresh() {
    const generation = ++this.refreshGeneration;
    try {
      const stats = await familyRequest<StatsDto>(
        `/stats?date=${this.data.date}&period=${this.data.period}`,
      );
      if (generation !== this.refreshGeneration) return;
      const records = stats.formulaRecords ?? [];
      const maxAmount = Math.max(
        ...records.map((record) => record.amountMl),
        1,
      );
      const feedingSlots = records.map((record) => ({
        id: record.id,
        time: formatTime(record.occurredAt).slice(11, 16),
        amountMl: record.amountMl,
        barWidth: `${Math.max(12, Math.round((record.amountMl / maxAmount) * 100))}%`,
      }));
      this.setData({
        stats,
        feedingSlots,
        breastMinutesDisplay: Math.round(stats.total?.breastMinutes ?? 0),
        error: "",
      });
      const chartSignature = `${this.data.period}:${this.data.date}:${
        stats.days
          ?.map((item) => `${item.date}-${item.formulaMl}-${item.formulaCount}`)
          .join(",") ?? ""
      }`;
      if (chartSignature !== this.chartSignature) {
        this.chartSignature = chartSignature;
        wx.nextTick(() => this.draw());
      }
    } catch (e) {
      if (generation === this.refreshGeneration)
        this.setData({ error: errorText(e) });
    }
  },
  async refreshInsights(force = false) {
    if (!state.baby) return;
    const key = insightKey(
      state.baby.id,
      this.data.date,
      this.data.insightWindow,
    );
    const cached = insightCache.get(key);
    if (!force && cached && Date.now() - cached.at < INSIGHT_CACHE_TTL) {
      this.setData({
        ...insightView(cached.value),
        insightLoading: false,
        insightError: "",
      });
      return;
    }
    if (insightInFlight?.key === key) return insightInFlight.promise;
    const generation = ++this.insightGeneration;
    const endDate = this.data.date;
    this.setData({ insightLoading: true, insightError: "" });
    const promise = (async () => {
      try {
        const insight = await familyRequest<InsightDto>(
          `/insights?endDate=${endDate}&window=${this.data.insightWindow}`,
        );
        insightCache.set(key, { at: Date.now(), value: insight });
        if (generation !== this.insightGeneration) return;
        this.setData({ ...insightView(insight), insightLoading: false });
      } catch (e) {
        if (generation !== this.insightGeneration) return;
        this.setData({ insightLoading: false, insightError: errorText(e) });
      }
    })();
    insightInFlight = { key, promise };
    try {
      await promise;
    } finally {
      if (insightInFlight?.promise === promise) insightInFlight = null;
    }
  },
  insightWindowChange(e: Event) {
    this.setData({ insightWindow: value(e) });
    void this.refreshInsights(true);
  },
  date(e: Event) {
    this.setData({ date: value(e) });
    void this.refresh();
    void this.refreshInsights(true);
  },
  period(e: Event) {
    this.setData({ period: value(e) });
    void this.refresh();
  },
  babyChange(e: Event) {
    const id = String(
      (e as unknown as { detail?: { id?: string } }).detail?.id ?? "",
    );
    if (!id || !state.selectBaby(id)) return;
    this.setData({
      stats: null,
      insight: null,
      feedingSlots: [],
      currentBabyId: id,
      stateBabyArchived: !!state.baby?.archived,
    });
    void this.refresh();
    void this.refreshInsights(true);
  },
  async mode(e: Event) {
    const mode = value(e);
    this.setData({ mode });
    if (this.data.archived || this.data.stateBabyArchived) return;
    try {
      await familyRequest("/preference", "PUT", { mode });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  previous() {
    this.shift(-1);
  },
  next() {
    this.shift(1);
  },
  shift(n: number) {
    const d = new Date(this.data.date + "T00:00:00+08:00");
    d.setTime(
      d.getTime() +
        n * (this.data.period === "week" ? 7 : 1) * 86400000 +
        8 * 3600000,
    );
    this.setData({ date: d.toISOString().slice(0, 10) });
    void this.refresh();
    void this.refreshInsights(true);
  },
  draw() {
    if (this.data.large || this.data.period !== "week") return;
    const rows = this.data.stats?.days;
    if (!rows) return;
    const width = wx.getWindowInfo().windowWidth - 64;
    const c = wx.createCanvasContext("feeding-chart", this);
    const max = Math.max(...rows.map((d) => d.formulaMl), 1);
    c.clearRect(0, 0, width, 180);
    rows.forEach((d, i) => {
      const cell = width / rows.length;
      const height = (d.formulaMl / max) * 110;
      c.setFillStyle(colors.primary);
      c.fillRect(i * cell + cell * 0.25, 140 - height, cell * 0.5, height);
      c.setFontSize(13);
      c.setTextAlign("center");
      c.setFillStyle(colors.text);
      c.fillText(String(d.formulaMl), i * cell + cell * 0.5, 130 - height);
      c.setFillStyle(colors.secondary);
      c.fillText(d.date.slice(5), i * cell + cell * 0.5, 164);
    });
    c.draw();
  },
  record() {
    if (this.data.archived || this.data.stateBabyArchived) return;
    go("/pages/record-form/index?type=formula_feed");
  },
});
