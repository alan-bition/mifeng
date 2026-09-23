import { familyRequest } from "../../services/api";
import { state } from "../../services/session";
import { realtime } from "../../services/realtime";
import {
  guard,
  style,
  errorText,
  go,
  type Event,
  data,
} from "../../utils/page";
import type { HomeDto, TodoDto } from "../../typings/api";
const quick = [
  ["formula_feed", "瓶喂", "baby-bottle"],
  ["breast_feed", "亲喂", "heart-handshake"],
  ["stool", "大便", "diaper"],
  ["sleep", "睡眠", "moon-stars"],
  ["temperature", "体温", "thermometer"],
  ["supplement", "补剂", "pill"],
  ["care", "护理", "bath"],
  ["more", "更多", "dots"],
].map(([type, label, icon]) => ({ type, label, icon }));
Page({
  data: {
    home: null as HomeDto | null,
    pending: [] as TodoDto[],
    completed: [] as TodoDto[],
    expanded: false,
    todayLabel: "",
    error: "",
    loading: true,
    quick,
    uiStyle: style(),
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
  },
  unsubscribe: null as (() => void) | null,
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    this.setData({ home: null, loading: true });
    try {
      if (await guard())
        this.unsubscribe = realtime.subscribe(() => this.refresh());
    } catch (e) {
      this.setData({ error: errorText(e), loading: false });
    }
  },
  onHide() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  },
  onUnload() {
    this.unsubscribe?.();
  },
  async refresh() {
    try {
      const home = await familyRequest<HomeDto>("/home");
      this.setData({
        home,
        todayLabel: `${Number(home.today.slice(5, 7))}月${Number(home.today.slice(8))}日`,
        pending: home.todos.filter((t) => t.state === "pending"),
        completed: home.todos.filter((t) => t.state !== "pending"),
        error: "",
        loading: false,
      });
    } catch (e) {
      this.setData({ error: errorText(e), loading: false });
    }
  },
  toggle() {
    this.setData({ expanded: !this.data.expanded });
  },
  family() {
    go("/pages/mine/family/index");
  },
  record(e: Event) {
    if (state.family?.archived) return;
    const type = data(e, "type");
    if (type === "more") {
      wx.switchTab({ url: "/pages/records/index" });
      return;
    }
    go(`/pages/record-form/index?type=${type}`);
  },
  history() {
    wx.setStorageSync("mifeng.records.tab", "history");
    wx.switchTab({ url: "/pages/records/index" });
  },
});
