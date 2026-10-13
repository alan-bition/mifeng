import { familyCount } from "../../services/capabilities";
import { entry } from "../../services/entry";
import { preparePublicShare, publicShareHandlers } from "../../services/share";
import { familyRequest } from "../../services/api";
import { state } from "../../services/session";
import { realtime } from "../../services/realtime";
import { normalizeHomeResponse } from "../../services/home";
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
  ...publicShareHandlers,
  onLoad() {
    this.setData({ singlePage: entry.singlePage });
  },
  data: {
    singlePage: true,
    familyCount: 0,
    guest: true,
    home: null as HomeDto | null,
    babies: [] as HomeDto["family"]["babies"],
    currentBabyId: "",
    pending: [] as TodoDto[],
    completed: [] as TodoDto[],
    expanded: false,
    todayLabel: "",
    error: "",
    loading: false,
    quick,
    uiStyle: style(),
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
  },
  visible: true,
  generation: 0,
  unsubscribe: null as (() => void) | null,
  async onShow() {
    this.visible = true;
    const generation = ++this.generation;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!preparePublicShare(this)) return;
    if (!state.token) {
      this.setData({
        guest: true,
        home: null,
        babies: [],
        currentBabyId: "",
        pending: [],
        completed: [],
        expanded: false,
        todayLabel: "今天",
        error: "",
        loading: false,
      });
      return;
    }
    this.setData({ guest: false, home: null, loading: true, error: "" });
    try {
      if ((await guard()) && this.visible && generation === this.generation)
        this.unsubscribe = realtime.subscribe(() => this.refresh());
    } catch (e) {
      if (generation !== this.generation || !this.visible) return;
      this.setData({ error: errorText(e), loading: false });
    }
  },
  onHide() {
    this.visible = false;
    this.generation++;
    this.unsubscribe?.();
    this.unsubscribe = null;
  },
  onUnload() {
    this.visible = false;
    this.generation++;
    this.unsubscribe?.();
  },
  async refresh() {
    const generation = ++this.generation;
    if (!state.token) {
      this.setData({
        guest: true,
        home: null,
        babies: [],
        currentBabyId: "",
        pending: [],
        completed: [],
        expanded: false,
        todayLabel: "今天",
        error: "",
        loading: false,
      });
      return;
    }
    try {
      const response = await familyRequest<unknown>("/home");
      if (generation !== this.generation || !this.visible) return;
      const home = normalizeHomeResponse(response, state.baby);
      this.setData({
        home,
        familyCount: familyCount(),
        babies: home.family.babies,
        currentBabyId: home.baby.id,
        todayLabel: `${Number(home.today.slice(5, 7))}月${Number(home.today.slice(8))}日`,
        pending: home.todos.filter((t) => t.state === "pending"),
        completed: home.todos.filter((t) => t.state !== "pending"),
        error: "",
        loading: false,
      });
    } catch (e) {
      if (generation !== this.generation || !this.visible) return;
      this.setData({ error: errorText(e), loading: false });
    }
  },
  toggle() {
    this.setData({ expanded: !this.data.expanded });
  },
  family() {
    go("/pages/mine/family/index");
  },
  login() {
    wx.navigateTo({ url: "/pages/login/index" });
  },
  babyChange(e: Event) {
    const id = String(
      (e as unknown as { detail?: { id?: string } }).detail?.id ?? "",
    );
    if (!id || !state.selectBaby(id)) return;
    this.setData({ home: null, loading: true, currentBabyId: id });
    void this.refresh();
  },
  record(e: Event) {
    if (!state.token) {
      this.login();
      return;
    }
    if (state.family?.archived || state.baby?.archived) return;
    const type = data(e, "type");
    if (type === "more") {
      wx.switchTab({ url: "/pages/records/index" });
      return;
    }
    go(`/pages/record-form/index?type=${type}`);
  },
  history() {
    if (!state.token) {
      this.login();
      return;
    }
    wx.setStorageSync("mifeng.records.tab", "history");
    wx.switchTab({ url: "/pages/records/index" });
  },
});
