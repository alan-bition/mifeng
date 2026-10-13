import { entry } from "../../services/entry";
import { preparePublicShare, publicShareHandlers } from "../../services/share";
import { API_BASE } from "../../services/config";
import { dataRevision } from "../../services/data-version";
import { familyRequest } from "../../services/api";
import { state } from "../../services/session";
import { realtime } from "../../services/realtime";
import { serverCapabilities } from "../../services/capabilities";
import { stoolView } from "../../utils/stats-stool";
import { monthlyView, shiftMonth } from "../../utils/stats-month";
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
const insightInFlight = new Map<string, Promise<InsightDto>>();
const statsCache = new Map<string, { at: number; value: StatsDto }>();
const statsInFlight = new Map<string, Promise<StatsDto>>();

function statsContext() {
  return `${API_BASE}:${state.user?.id}:${state.family?.id}:${state.epoch}:${state.baby?.id}`;
}
function statsKey(period: string, date: string) {
  return `${statsContext()}:${dataRevision()}:${period}:${date}:${today()}`;
}

function insightKey(babyId: string, date: string, window: string) {
  return `${API_BASE}:${state.user?.id}:${state.family?.id}:${state.epoch}:${dataRevision()}:${babyId}:${date}:${window}`;
}

function insightView(insight: InsightDto) {
  const percentText = (v: number | null) =>
    v === null ? "暂无可比数据" : `${Math.abs(v)}%${v >= 0 ? "增加" : "减少"}`;
  const maxDaily = Math.max(...insight.daily.map((item) => item.formulaMl), 1);
  return {
    insight: { summary: insight.summary },
    insightPeriods: insight.rhythm.periods,
    insightDaily: insight.daily.map((item) => ({
      date: item.date.slice(5),
      formulaMl: item.formulaMl,
      formulaCount: item.formulaCount,
      breastMinutes: Math.round(item.breastMinutes),
      barWidth: `${Math.round((item.formulaMl / maxDaily) * 100)}%`,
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
    stool: null as ReturnType<typeof stoolView>["stool"],
    stoolSupported: false,
    stoolRange: "",
    stoolDisplayedPeriod: "day",
    stoolEnd: "",
    stoolAverage: "—",
    stoolAmounts: [] as ReturnType<typeof stoolView>["stoolAmounts"],
    stoolBars: [] as ReturnType<typeof stoolView>["stoolBars"],
    stoolOrientation: "vertical",
    stoolDetailsExpanded: true,
    stoolDetails: [] as Array<{
      id: string;
      date: string;
      time: string;
      amount: string;
      groupStart: boolean;
    }>,
    stoolDetailsLoading: false,
    stoolDetailsError: "",
    stoolNextCursor: null as string | null,
    stoolDetailsLoaded: false,
    statsDisplayedRange: "",

    singlePage: true,
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    stats: null as StatsDto | null,
    weekLabel: "",
    insight: null as Pick<InsightDto, "summary"> | null,
    insightDisplayedWindow: "",
    insightDisplayedDate: "",
    insightScrollTarget: "",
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
    orientation: "horizontal",
    orientations: [
      { value: "horizontal", label: "横向" },
      { value: "vertical", label: "竖向" },
    ],
    weeklyBars: [] as Array<{
      date: string;
      formulaMl: number;
      barWidth: string;
    }>,
    feedingSlots: [] as Array<{
      id: string;
      time: string;
      amountMl: number;
      barWidth: string;
    }>,
    breastMinutesDisplay: 0,
    date: today(),
    month: today().slice(0, 7),
    currentMonth: today().slice(0, 7),
    monthlySupported: false,
    monthAsOf: "",
    monthRangeLabel: "",
    monthElapsedDays: 0,
    monthRecordedDays: 0,
    monthAverage: 0,
    monthTotalText: "0",
    monthlyBars: [] as ReturnType<typeof monthlyView>["monthlyBars"],
    monthDetailsExpanded: false,
    monthScrollTarget: "",
    statsLoading: false,
    statsDisplayedMonth: "",
    period: "day",
    periods: [
      { value: "day", label: "每日" },
      { value: "week", label: "每周" },
      { value: "month", label: "每月" },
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
  stoolDetailGeneration: 0,
  stoolDetailKey: "",
  stoolDetailsAt: 0,
  refreshGeneration: 0,
  insightGeneration: 0,
  visible: true,
  insightContext: "",
  statsContext: "",
  statsDisplayedPeriod: "",
  statsFingerprint: "",
  insightCommittedKey: "",
  async onShow() {
    this.visible = true;
    const generation = ++this.refreshGeneration;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!preparePublicShare(this)) return;
    if (
      !(await guard()) ||
      !this.visible ||
      generation !== this.refreshGeneration
    )
      return;
    this.setData({
      stats: null,
      stool: null,
      stoolDetails: [],
      stoolDetailsLoaded: false,
      stoolDetailsLoading: false,
      stoolSupported: serverCapabilities().stoolStats === true,
      insight: null,
      feedingSlots: [],
      mode: state.family?.mode ?? "formula_only",
      archived: !!state.family?.archived,
      stateBabyArchived: !!state.baby?.archived,
      babies: state.family?.babies ?? [],
      currentBabyId: state.baby?.id ?? "",
      monthlySupported: serverCapabilities().monthlyStats,
      currentMonth: today().slice(0, 7),
      ...(!serverCapabilities().monthlyStats && this.data.period === "month"
        ? { period: "day", orientation: "horizontal" }
        : {}),
    });
    this.unsubscribe = realtime.subscribe(() => this.refresh(true));
    if (this.data.period !== "month") void this.refreshInsights();
  },
  onHide() {
    this.visible = false;
    this.refreshGeneration++;
    this.stoolDetailGeneration++;
    this.insightGeneration++;
    this.unsubscribe?.();
  },
  onUnload() {
    this.visible = false;
    this.refreshGeneration++;
    this.stoolDetailGeneration++;
    this.insightGeneration++;
    this.unsubscribe?.();
  },
  retryStats() {
    return this.refresh(true);
  },
  async refresh(force = false) {
    if (!this.visible) return;
    const generation = ++this.refreshGeneration;
    const period = this.data.period;
    const date = period === "month" ? `${this.data.month}-01` : this.data.date;
    const key = statsKey(period, date);
    const context = statsContext();
    // 选择离开原范围时立即撤销明细请求，防止 A→B→A 接受旧响应。
    if (this.stoolDetailKey && !this.stoolDetailKey.startsWith(`${key}:`)) {
      this.stoolDetailGeneration++;
      this.stoolDetailKey = "";
      this.setData({ stoolDetailsLoading: false });
    }
    const isCurrent = () =>
      this.visible &&
      generation === this.refreshGeneration &&
      context === statsContext() &&
      key ===
        statsKey(
          this.data.period,
          this.data.period === "month"
            ? `${this.data.month}-01`
            : this.data.date,
        );
    const commit = (stats: StatsDto) => {
      if (!isCurrent()) return;
      const fingerprint = JSON.stringify(stats);
      const unchangedStats =
        !!this.data.stats &&
        this.statsContext === context &&
        this.statsDisplayedPeriod === period &&
        this.data.statsDisplayedRange === `${stats.start}—${stats.end}` &&
        this.statsFingerprint === fingerprint;
      this.statsFingerprint = fingerprint;
      this.statsContext = context;
      this.statsDisplayedPeriod = period;
      if (unchangedStats) {
        if (this.data.statsLoading || this.data.error)
          this.setData({ statsLoading: false, error: "" });
        if (this.data.stoolDetailsExpanded) void this.loadStoolDetails();
        if (period === "month") void this.refreshInsights();
        return;
      }
      const records = stats.formulaRecords ?? [];
      const maxAmount = Math.max(
        ...records.map((record) => record.amountMl),
        1,
      );
      const rangeStart = stats.start || date;
      const rangeEnd = stats.end || date;
      const maxDay = Math.max(...(stats.days ?? []).map((d) => d.formulaMl), 1);
      const { stool: _stool, ...statsWithoutStool } = stats;
      this.setData({
        stats: { ...statsWithoutStool, ...(stats.days ? { days: [] } : {}) },
        ...stoolView(
          serverCapabilities().stoolStats
            ? stats
            : { ...stats, stool: undefined },
        ),
        stoolDisplayedPeriod: period,
        stoolEnd: stats.end,
        stoolSupported: serverCapabilities().stoolStats === true,
        statsDisplayedRange: `${stats.start}—${stats.end}`,
        ...(period === "month" ? monthlyView(stats) : {}),
        statsDisplayedMonth: period === "month" ? date.slice(0, 7) : "",
        statsLoading: false,
        weeklyBars:
          period === "month"
            ? []
            : (stats.days ?? []).map((d) => ({
                date: d.date.slice(5),
                formulaMl: d.formulaMl,
                barWidth: `${Math.round((d.formulaMl / maxDay) * 100)}%`,
              })),
        weekLabel: `${Number(rangeStart.slice(5, 7))}月${Number(rangeStart.slice(8))}日—${rangeStart.slice(0, 7) === rangeEnd.slice(0, 7) ? "" : Number(rangeEnd.slice(5, 7)) + "月"}${Number(rangeEnd.slice(8))}日`,
        feedingSlots: records.map((record) => ({
          id: record.id,
          time: formatTime(record.occurredAt).slice(11, 16),
          amountMl: record.amountMl,
          barWidth: `${Math.round((record.amountMl / maxAmount) * 100)}%`,
        })),
        breastMinutesDisplay: Math.round(stats.total?.breastMinutes ?? 0),
        error: "",
      });
      this.stoolDetailGeneration++;
      this.stoolDetailKey = "";
      this.setData({
        stoolDetails: [],
        stoolNextCursor: null,
        stoolDetailsLoaded: false,
        stoolDetailsLoading: false,
        stoolDetailsError: "",
      });
      if (this.data.stoolDetailsExpanded) void this.loadStoolDetails();
      if (period === "month") void this.refreshInsights(force === true);
    };
    {
      const cached = statsCache.get(key);
      if (
        force !== true &&
        cached &&
        Date.now() - cached.at < INSIGHT_CACHE_TTL
      ) {
        commit(cached.value);
        return;
      }
      if (
        !(
          force === true &&
          this.statsContext === context &&
          this.statsDisplayedPeriod === period &&
          this.data.stats
        )
      )
        this.setData({
          statsLoading: true,
          error: "",
          ...(this.statsContext !== context ||
          this.statsDisplayedPeriod !== period
            ? { stats: null, insight: null }
            : {}),
        });
    }
    try {
      let promise = statsInFlight.get(key);
      if (!promise) {
        promise = familyRequest<StatsDto>(
          `/stats?date=${date}&period=${period}`,
        );
        {
          promise = promise
            .then((stats) => {
              if (serverCapabilities().stoolStats && !stats.stool)
                throw new Error("服务器大便统计响应不完整，请重试");
              if (
                period === "month" &&
                (!stats.asOf ||
                  stats.start !== date ||
                  stats.asOf < stats.start ||
                  stats.asOf > stats.end ||
                  stats.days.length !== Number(stats.end.slice(8)))
              )
                throw new Error("服务器月度统计响应不完整，请重试");
              if (key === statsKey(period, date)) {
                statsCache.delete(key);
                statsCache.set(key, { at: Date.now(), value: stats });
                while (statsCache.size > 20)
                  statsCache.delete(statsCache.keys().next().value!);
              }
              return stats;
            })
            .finally(() => {
              if (statsInFlight.get(key) === promise) statsInFlight.delete(key);
            });
          statsInFlight.set(key, promise);
        }
      }
      commit(await promise);
    } catch (e) {
      if (isCurrent())
        this.setData({ error: errorText(e), statsLoading: false });
    }
  },
  async refreshInsights(force = false, requestedWindow?: string) {
    const window = requestedWindow ?? this.data.insightWindow;
    if (!this.visible) return;
    if (
      this.data.period === "month" &&
      (this.data.statsDisplayedMonth !== this.data.month ||
        !this.data.monthAsOf)
    )
      return;
    if (!state.baby?.id) {
      this.setData({
        insight: null,
        insightLoading: false,
        insightError: "当前服务器暂不支持趋势洞察",
      });
      return;
    }
    const generation = ++this.insightGeneration;
    const date =
      this.data.period === "month" ? this.data.monthAsOf : this.data.date;
    const key = insightKey(state.baby.id, date, window);
    const context = `${API_BASE}:${state.user?.id}:${state.family?.id}:${state.epoch}:${state.baby.id}`;
    const preserve =
      this.insightContext === context &&
      this.data.insightDisplayedDate === date &&
      !!this.data.insight;
    const selection = { insightWindow: window };
    const commit = (insight: InsightDto) => {
      this.insightContext = context;
      this.insightCommittedKey = key;
      this.setData({
        ...selection,
        ...insightView(insight),
        insightDisplayedWindow: window,
        insightDisplayedDate: date,
        insightScrollTarget: `insight-${window}-${insight.daily.length - 1}`,
        insightLoading: false,
        insightError: "",
      });
    };
    const cached = insightCache.get(key);
    if (
      force !== true &&
      cached &&
      Date.now() - cached.at < INSIGHT_CACHE_TTL
    ) {
      if (
        this.insightCommittedKey === key &&
        this.data.insightDisplayedWindow === window &&
        !!this.data.insight &&
        !this.data.insightLoading &&
        !this.data.insightError
      )
        return;
      commit(cached.value);
      return;
    }
    this.setData({
      ...selection,
      insightLoading: true,
      insightError: "",
      ...(!preserve
        ? {
            insight: null,
            insightDaily: [],
            insightPeriods: [],
            insightScrollTarget: "",
          }
        : {}),
    });
    let promise = insightInFlight.get(key);
    if (!promise) {
      promise = familyRequest<InsightDto>(
        `/insights?endDate=${date}&window=${window}`,
      );
      insightInFlight.set(key, promise);
    }
    try {
      const insight = await promise;
      insightCache.delete(key);
      insightCache.set(key, { at: Date.now(), value: insight });
      while (insightCache.size > 20)
        insightCache.delete(insightCache.keys().next().value!);
      if (
        this.visible &&
        generation === this.insightGeneration &&
        key ===
          insightKey(
            state.baby?.id ?? "",
            this.data.period === "month" ? this.data.monthAsOf : this.data.date,
            this.data.insightWindow,
          )
      )
        commit(insight);
    } catch (e) {
      if (
        this.visible &&
        generation === this.insightGeneration &&
        key ===
          insightKey(
            state.baby?.id ?? "",
            this.data.period === "month" ? this.data.monthAsOf : this.data.date,
            this.data.insightWindow,
          )
      )
        this.setData({
          insightLoading: false,
          insightError:
            (e as { code?: string }).code === "NOT_FOUND"
              ? "当前服务器暂不支持趋势洞察"
              : errorText(e),
        });
    } finally {
      if (insightInFlight.get(key) === promise) insightInFlight.delete(key);
    }
  },
  orientation(e: Event) {
    const next = value(e);
    if (
      !["horizontal", "vertical"].includes(next) ||
      next === this.data.orientation
    )
      return;
    this.setData({ orientation: next });
  },
  insightWindowChange(e: Event) {
    const next = value(e);
    if (!["7", "30"].includes(next) || next === this.data.insightWindow) return;
    return this.refreshInsights(false, next);
  },
  retryInsights() {
    return this.refreshInsights(true);
  },
  stoolOrientationChange(e: Event) {
    const next = value(e);
    if (
      next === this.data.stoolOrientation ||
      !["horizontal", "vertical"].includes(next)
    )
      return;
    this.setData({ stoolOrientation: next });
  },
  toggleStoolDetails() {
    this.setData({ stoolDetailsExpanded: !this.data.stoolDetailsExpanded });
    if (this.data.stoolDetailsExpanded) void this.loadStoolDetails();
  },
  retryStoolDetails() {
    return this.loadStoolDetails(
      this.data.stoolDetailsLoaded && !!this.data.stoolNextCursor,
      true,
    );
  },
  moreStoolDetails() {
    return this.loadStoolDetails(true);
  },
  async loadStoolDetails(more = false, retry = false) {
    const stats = this.data.stats,
      stool = this.data.stool;
    if (
      !this.visible ||
      !this.data.stoolSupported ||
      !stats ||
      !stool ||
      !this.data.stoolDetailsExpanded ||
      this.data.statsLoading ||
      this.data.error
    )
      return;
    const requested = statsKey(
      this.data.period,
      this.data.period === "month" ? `${this.data.month}-01` : this.data.date,
    );
    if (
      this.data.statsDisplayedRange !== `${stats.start}—${stats.end}` ||
      this.statsDisplayedPeriod !== this.data.period
    )
      return;
    const key = `${requested}:${stats.start}:${stool.asOf}`;
    if (this.stoolDetailKey === key && this.data.stoolDetailsLoading) return;
    if (
      !more &&
      !retry &&
      this.stoolDetailKey === key &&
      this.data.stoolDetailsLoaded &&
      Date.now() - this.stoolDetailsAt < INSIGHT_CACHE_TTL
    )
      return;
    if (more && !this.data.stoolNextCursor) return;
    if (!stool.totalCount || !stool.elapsedDays) {
      this.setData({
        stoolDetailsLoaded: true,
        stoolDetails: [],
        stoolNextCursor: null,
      });
      return;
    }
    const cursor = more ? this.data.stoolNextCursor : null;
    const generation = ++this.stoolDetailGeneration;
    this.stoolDetailKey = key;
    this.setData({ stoolDetailsLoading: true, stoolDetailsError: "" });
    const isCurrent = () =>
      this.visible &&
      generation === this.stoolDetailGeneration &&
      requested ===
        statsKey(
          this.data.period,
          this.data.period === "month"
            ? `${this.data.month}-01`
            : this.data.date,
        );
    try {
      const query =
        stats.start === stats.end
          ? `date=${stats.start}`
          : `startDate=${stats.start}&endDate=${stool.asOf}`;
      const result = await familyRequest<{
        records: Array<{
          id: string;
          occurredAt: string;
          stoolAmount: string | null;
        }>;
        nextCursor: string | null;
      }>(
        `/records?type=stool&${query}&limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      if (!isCurrent()) return;
      const existing = more ? this.data.stoolDetails : [];
      const seen = new Set(existing.map((r) => r.id));
      const rows = result.records
        .filter((r) => !seen.has(r.id))
        .map((r) => ({
          id: r.id,
          date: formatTime(r.occurredAt).slice(0, 10),
          time: formatTime(r.occurredAt).slice(11, 16),
          amount: ["多", "一般", "少"].includes(r.stoolAmount ?? "")
            ? r.stoolAmount!
            : "未填写",
          groupStart: false,
        }));
      const combined = [...existing, ...rows].map((r, i, a) => ({
        ...r,
        groupStart: i === 0 || r.date !== a[i - 1]?.date,
      }));
      this.stoolDetailsAt = Date.now();
      this.setData({
        stoolDetails: combined,
        stoolNextCursor: result.nextCursor,
        stoolDetailsLoaded: true,
        stoolDetailsLoading: false,
      });
    } catch (e) {
      if (isCurrent())
        this.setData({
          stoolDetailsLoading: false,
          stoolDetailsError: errorText(e),
        });
    }
  },
  date(e: Event) {
    if (value(e) === this.data.date) return;
    this.setData({ date: value(e) });
    void this.refresh();
    void this.refreshInsights(true);
  },
  period(e: Event) {
    const next = value(e);
    if (!["day", "week", "month"].includes(next) || next === this.data.period)
      return;
    if (next === "month" && !serverCapabilities().monthlyStats) {
      wx.showToast({ title: "当前服务器暂不支持每月统计", icon: "none" });
      return;
    }
    this.insightGeneration++;
    this.setData({
      period: next,
      stoolDetails: [],
      stoolDetailsExpanded: next === "day",
      stoolOrientation: "vertical",
      orientation: next === "day" ? "horizontal" : "vertical",
      stats: null,
      statsLoading: true,
    });
    const pending = this.refresh();
    if (next !== "month") void this.refreshInsights();
    return pending;
  },
  monthChange(e: Event) {
    return this.selectMonth(value(e).slice(0, 7));
  },
  selectMonth(month: string) {
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      month > today().slice(0, 7) ||
      month === this.data.month
    )
      return;
    this.insightGeneration++;
    this.setData({
      month,
      monthDetailsExpanded: false,
      currentMonth: today().slice(0, 7),
    });
    return this.refresh();
  },
  toggleMonthDetails() {
    this.setData({ monthDetailsExpanded: !this.data.monthDetailsExpanded });
  },
  babyChange(e: Event) {
    const id = String(
      (e as unknown as { detail?: { id?: string } }).detail?.id ?? "",
    );
    if (!id || !state.selectBaby(id)) return;
    this.insightGeneration++;
    this.setData({
      stats: null,
      stool: null,
      stoolDetails: [],
      stoolDetailsLoaded: false,
      stoolDetailsLoading: false,
      stoolSupported: serverCapabilities().stoolStats === true,
      insight: null,
      feedingSlots: [],
      currentBabyId: id,
      stateBabyArchived: !!state.baby?.archived,
    });
    void this.refresh();
    if (this.data.period !== "month") void this.refreshInsights(true);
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
    if (this.data.period === "month")
      return this.selectMonth(shiftMonth(this.data.month, n));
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
  record() {
    if (this.data.archived || this.data.stateBabyArchived) return;
    go("/pages/record-form/index?type=formula_feed");
  },
});
