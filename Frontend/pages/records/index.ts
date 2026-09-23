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
  type Event,
} from "../../utils/page";
import type { RecordDto, TimerDto } from "../../typings/api";
const groups = [
  {
    name: "喂养与补剂",
    items: [
      { type: "formula_feed", label: "瓶喂", icon: "baby-bottle" },
      { type: "breast_feed", label: "亲喂计时与补录", icon: "heart-handshake" },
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
      { type: "care", label: "洗澡、排气操、外出与自定义", icon: "bath" },
    ],
  },
  {
    name: "睡眠",
    items: [{ type: "sleep", label: "睡眠计时与补录", icon: "moon-stars" }],
  },
];
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    tab: "new",
    tabs: [
      { value: "new", label: "新增记录" },
      { value: "history", label: "历史记录" },
    ],
    groups,
    types: [
      { value: "", label: "全部" },
      ...groups.flatMap((g) =>
        g.items.map((i) => ({
          value: i.type,
          label: i.label.replace("计时与补录", ""),
        })),
      ),
    ],
    filter: "",
    date: "",
    records: [] as RecordDto[],
    timers: [] as TimerDto[],
    nextCursor: null as string | null,
    error: "",
    loading: true,
    loadingMore: false,
    archived: false,
    uiStyle: style(),
  },
  visiblePages: 1,
  loadGeneration: 0,
  unsubscribe: null as (() => void) | null,
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!(await guard())) return;
    const tab = wx.getStorageSync("mifeng.records.tab");
    wx.removeStorageSync("mifeng.records.tab");
    this.visiblePages = 1;
    this.setData({
      tab: state.family?.archived ? "history" : tab || this.data.tab,
      archived: !!state.family?.archived,
      records: [],
      timers: [],
    });
    this.unsubscribe = realtime.subscribe(() => this.refresh());
  },
  onHide() {
    this.loadGeneration++;
    this.unsubscribe?.();
  },
  onUnload() {
    this.loadGeneration++;
    this.unsubscribe?.();
  },
  async refresh() {
    const generation = ++this.loadGeneration;
    const pages = this.visiblePages;
    const query = `?limit=50${this.data.filter ? "&type=" + this.data.filter : ""}${this.data.date ? "&date=" + this.data.date : ""}`;
    try {
      const [result, timers] = await Promise.all([
        (async () => {
          const records: RecordDto[] = [];
          let nextCursor: string | null = null;
          for (let page = 0; page < pages; page++) {
            const r: { records: RecordDto[]; nextCursor: string | null } =
              await familyRequest<{
                records: RecordDto[];
                nextCursor: string | null;
              }>(
                "/records" +
                  query +
                  (nextCursor ? "&cursor=" + nextCursor : ""),
              );
            if (generation !== this.loadGeneration) return null;
            records.push(...r.records);
            nextCursor = r.nextCursor;
            if (!nextCursor) break;
          }
          return { records, nextCursor };
        })(),
        familyRequest<TimerDto[]>("/timers"),
      ]);
      if (!result || generation !== this.loadGeneration) return;
      this.setData({ ...result, timers, error: "", loading: false });
    } catch (e) {
      if (generation === this.loadGeneration)
        this.setData({ error: errorText(e), loading: false });
    } finally {
      if (generation === this.loadGeneration)
        this.setData({ loadingMore: false });
    }
  },
  async more() {
    if (!this.data.nextCursor || this.data.loadingMore) return;
    this.visiblePages++;
    this.setData({ loadingMore: true });
    await this.refresh();
  },
  tabChange(e: Event) {
    this.setData({ tab: value(e) });
  },
  filter(e: Event) {
    this.visiblePages = 1;
    this.setData({
      filter: data(e, "type"),
      records: [],
      nextCursor: null,
      loading: true,
    });
    void this.refresh();
  },
  dateChange(e: Event) {
    this.visiblePages = 1;
    this.setData({
      date: value(e),
      records: [],
      nextCursor: null,
      loading: true,
    });
    void this.refresh();
  },
  clearDate() {
    this.visiblePages = 1;
    this.setData({ date: "", records: [], nextCursor: null, loading: true });
    void this.refresh();
  },
  record(e: Event) {
    go("/pages/record-form/index?type=" + data(e, "type"));
  },
  emptyAction() {
    go("/pages/record-form/index?type=" + (this.data.filter || "formula_feed"));
  },
});
