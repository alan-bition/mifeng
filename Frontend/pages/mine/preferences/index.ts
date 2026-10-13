import {
  guard,
  style,
  value,
  errorText,
  type Event,
} from "../../../utils/page";
import { state } from "../../../services/session";
import { familyRequest } from "../../../services/api";
Page({
  terms() {
    wx.navigateTo({ url: "/pages/legal/index?type=terms" });
  },
  privacy() {
    wx.navigateTo({ url: "/pages/legal/index?type=privacy" });
  },
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    mode: "formula_only",
    options: [
      { value: "formula_only", label: "仅奶粉" },
      { value: "formula_plus_breast", label: "奶粉＋亲喂" },
    ],
    archived: false,
    error: "",
    uiStyle: style(),
  },
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (await guard())
      this.setData({
        mode: state.family?.mode ?? "formula_only",
        archived: !!state.family?.archived,
      });
  },
  async change(e: Event) {
    const mode = value(e);
    this.setData({ mode });
    if (this.data.archived) return;
    try {
      await familyRequest("/preference", "PUT", { mode });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
});
