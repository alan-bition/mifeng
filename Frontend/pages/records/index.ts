import { entry } from "../../services/entry";
import { preparePublicShare, publicShareHandlers } from "../../services/share";
import { familyRequest } from "../../services/api";
import { realtime } from "../../services/realtime";
import { state } from "../../services/session";
import {
  guard,
  style,
  errorText,
  go,
  value,
  data,
  today,
  type Event,
} from "../../utils/page";
import type { Family, RecordDto, TimerDto } from "../../typings/api";
import { serverCapabilities } from "../../services/capabilities";
const descriptions: Record<string, string> = {
  formula_feed: "预填宝宝常用奶量",
  breast_feed: "计时或补录起止时间",
  supplement: "记录维生素、药物等项目",
  temperature: "记录体温数值",
  stool: "记录量与红屁屁状态",
  diaper_rash: "独立补录皮肤状态",
  care: "洗澡、排气操、外出与自定义",
  sleep: "计时或补录起止时间",
};
const groups = [
  {
    name: "喂养与补剂",
    items: [
      { type: "formula_feed", label: "瓶喂", icon: "baby-bottle" },
      { type: "breast_feed", label: "亲喂", icon: "heart-handshake" },
      { type: "supplement", label: "补剂", icon: "pill" },
    ],
  },
  {
    name: "身体状况",
    items: [
      { type: "temperature", label: "体温", icon: "thermometer" },
      { type: "stool", label: "大便", icon: "diaper" },
      { type: "diaper_rash", label: "红屁屁", icon: "diaper" },
    ],
  },
  {
    name: "日常护理",
    items: [
      { type: "care", label: "护理", icon: "bath" },
      { type: "sleep", label: "睡眠", icon: "moon-stars" },
    ],
  },
].map((group) => ({
  ...group,
  items: group.items.map((item) => ({
    ...item,
    description: descriptions[item.type],
  })),
}));
function range(date: string, period: string) {
  if (period === "day") return { label: date, query: `date=${date}` };
  const end = new Date(`${date}T00:00:00+08:00`);
  let startDate: string, endDate: string;
  if (period === "week") {
    startDate = new Date(end.getTime() - 6 * 86400000 + 8 * 3600000)
      .toISOString()
      .slice(0, 10);
    endDate = date;
  } else {
    startDate = `${date.slice(0, 7)}-01`;
    endDate = new Date(
      Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0),
    )
      .toISOString()
      .slice(0, 10);
  }
  return {
    label:
      period === "month"
        ? `${date.slice(0, 4)}年${Number(date.slice(5, 7))}月`
        : `${startDate.slice(5)} — ${endDate.slice(5)}`,
    query: `startDate=${startDate}&endDate=${endDate}`,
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
    tab: "new",
    tabs: [
      { value: "new", label: "新增记录" },
      { value: "history", label: "历史记录" },
    ],
    groups,
    babies: [] as Family["babies"],
    currentBabyId: "",
    types: [
      { value: "", label: "全部" },
      ...groups.flatMap((g) =>
        g.items.map((i) => ({
          value: i.type,
          label: i.type === "care" ? "护理" : i.label.replace("计时与补录", ""),
        })),
      ),
    ],
    periods: [
      { value: "day", label: "按天" },
      { value: "week", label: "按周" },
      { value: "month", label: "按月" },
    ],
    period: "day",
    date: today(),
    dateLabel: today(),
    rangeSupported: false,
    filtersExpanded: false,
    filter: "",
    records: [] as RecordDto[],
    timers: [] as TimerDto[],
    nextCursor: null as string | null,
    error: "",
    loading: true,
    loadingMore: false,
    archived: false,
    stateBabyArchived: false,
    uiStyle: style(),
  },
  loadGeneration: 0,
  visible: true,
  unsubscribe: null as (() => void) | null,
  async onShow() {
    this.visible = true;
    const generation = ++this.loadGeneration;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (
      !preparePublicShare(this) ||
      !(await guard()) ||
      !this.visible ||
      generation !== this.loadGeneration
    )
      return;
    const tab = wx.getStorageSync("mifeng.records.tab");
    wx.removeStorageSync("mifeng.records.tab");
    const nextTab =
      state.family?.archived || state.baby?.archived
        ? "history"
        : tab || this.data.tab;
    const supported = serverCapabilities().recordDateRange;
    this.setData({
      tab: nextTab,
      period: supported ? this.data.period : "day",
      rangeSupported: supported,
      filtersExpanded: false,
      archived: !!state.family?.archived,
      stateBabyArchived: !!state.baby?.archived,
      babies: state.family?.babies ?? [],
      currentBabyId: state.baby?.id ?? "",
      records: [],
      timers: [],
      nextCursor: null,
    });
    this.startRefresh();
  },
  startRefresh() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (
      this.data.tab === "new" &&
      !this.data.archived &&
      !this.data.stateBabyArchived
    )
      this.unsubscribe = realtime.subscribe(() => this.refresh());
    else void this.refresh();
  },
  onHide() {
    this.visible = false;
    this.loadGeneration++;
    this.unsubscribe?.();
    this.unsubscribe = null;
  },
  onUnload() {
    this.onHide();
  },
  async refresh() {
    const generation = ++this.loadGeneration;
    if (this.data.tab === "new") {
      try {
        const timers = await familyRequest<TimerDto[]>("/timers");
        if (generation === this.loadGeneration)
          this.setData({ timers, loading: false, error: "" });
      } catch (e) {
        if (generation === this.loadGeneration)
          this.setData({ error: errorText(e), loading: false });
      }
      return;
    }
    this.setData({ loading: true, loadingMore: false });
    await this.loadRecords(generation, false);
  },
  async loadRecords(generation: number, append: boolean) {
    const selected = range(this.data.date, this.data.period);
    this.setData({ dateLabel: selected.label });
    try {
      const result = await familyRequest<{
        records: RecordDto[];
        nextCursor: string | null;
      }>(
        `/records?limit=10&${selected.query}${this.data.filter ? "&type=" + this.data.filter : ""}${append && this.data.nextCursor ? "&cursor=" + this.data.nextCursor : ""}`,
      );
      if (generation !== this.loadGeneration) return;
      const seen = new Set(this.data.records.map((r) => r.id));
      const rows = append
        ? result.records.filter((r) => !seen.has(r.id))
        : result.records;
      const patch: Record<string, unknown> = {
        nextCursor: result.nextCursor,
        error: "",
      };
      if (append)
        rows.forEach((r, i) => {
          patch[`records[${this.data.records.length + i}]`] = r;
        });
      else patch.records = rows;
      this.setData(patch);
    } catch (e) {
      if (generation === this.loadGeneration)
        this.setData({ error: errorText(e) });
    } finally {
      if (generation === this.loadGeneration)
        this.setData({ loading: false, loadingMore: false });
    }
  },
  async more() {
    if (!this.data.nextCursor || this.data.loadingMore || this.data.loading)
      return;
    this.setData({ loadingMore: true });
    await this.loadRecords(this.loadGeneration, true);
  },
  tabChange(e: Event) {
    this.setData({ tab: value(e), records: [], nextCursor: null });
    this.startRefresh();
  },
  periodChange(e: Event) {
    const period = value(e);
    if (period !== "day" && !this.data.rangeSupported) {
      wx.showToast({ title: "当前服务器暂不支持周月查询", icon: "none" });
      return;
    }
    this.setData({ period });
    this.reset();
  },
  reset() {
    this.setData({ records: [], nextCursor: null });
    void this.refresh();
  },
  filter(e: Event) {
    this.setData({ filter: data(e, "type") });
    this.reset();
  },
  dateChange(e: Event) {
    const v = value(e);
    this.setData({ date: v.length === 7 ? `${v}-01` : v });
    this.reset();
  },
  clearDate() {
    this.setData({ date: today(), filter: "", period: "day" });
    this.reset();
  },
  record(e: Event) {
    if (!state.family?.archived && !state.baby?.archived)
      go("/pages/record-form/index?type=" + data(e, "type"));
  },
  babyChange(e: Event) {
    const id = String(
      (e as unknown as { detail?: { id?: string } }).detail?.id ?? "",
    );
    if (!id || !state.selectBaby(id)) return;
    this.setData({
      records: [],
      timers: [],
      nextCursor: null,
      currentBabyId: id,
      stateBabyArchived: !!state.baby?.archived,
      tab: state.baby?.archived ? "history" : this.data.tab,
    });
    this.startRefresh();
  },
  toggleFilters() {
    this.setData({ filtersExpanded: !this.data.filtersExpanded });
  },
  emptyAction() {
    if (!state.family?.archived && !state.baby?.archived)
      go(
        "/pages/record-form/index?type=" + (this.data.filter || "formula_feed"),
      );
  },
});
