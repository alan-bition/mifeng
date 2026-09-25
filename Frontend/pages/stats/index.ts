import { colors } from "../../tokens/colors";
import { familyRequest } from "../../services/api";
import { state } from "../../services/session";
import { realtime } from "../../services/realtime";
import {
  guard,
  style,
  today,
  errorText,
  value,
  go,
  type Event,
} from "../../utils/page";
import type { StatsDto } from "../../typings/api";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    stats: null as StatsDto | null,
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
    error: "",
    uiStyle: style(),
  },
  unsubscribe: null as (() => void) | null,
  refreshGeneration: 0,
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!(await guard())) return;
    this.setData({
      stats: null,
      mode: state.family?.mode ?? "formula_only",
      archived: !!state.family?.archived,
    });
    this.unsubscribe = realtime.subscribe(() => this.refresh());
  },
  onHide() {
    this.refreshGeneration++;
    this.unsubscribe?.();
  },
  onUnload() {
    this.refreshGeneration++;
    this.unsubscribe?.();
  },
  async refresh() {
    const generation = ++this.refreshGeneration;
    try {
      const stats = await familyRequest<StatsDto>(
        `/stats?date=${this.data.date}&period=${this.data.period}`,
      );
      if (generation !== this.refreshGeneration) return;
      this.setData({
        stats,
        breastMinutesDisplay: Math.round(stats.total?.breastMinutes ?? 0),
        error: "",
      });
      wx.nextTick(() => this.draw());
    } catch (e) {
      if (generation === this.refreshGeneration)
        this.setData({ error: errorText(e) });
    }
  },
  date(e: Event) {
    this.setData({ date: value(e) });
    void this.refresh();
  },
  period(e: Event) {
    this.setData({ period: value(e) });
    void this.refresh();
  },
  async mode(e: Event) {
    const mode = value(e);
    this.setData({ mode });
    if (this.data.archived) return;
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
  },
  draw() {
    if (this.data.large) return;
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
    go("/pages/record-form/index?type=formula_feed");
  },
});
