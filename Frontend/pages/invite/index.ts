import { state } from "../../services/session";
import { request } from "../../services/api";
import { style, errorText, invalidateFamilyCache } from "../../utils/page";
import type { Family } from "../../typings/api";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    familyName: "",
    error: "",
    busy: false,
    uiStyle: style(),
  },
  onLoad(q) {
    if (q.invite) state.setInvite(q.invite);
  },
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!state.token) {
      wx.redirectTo({ url: "/pages/login/index" });
      return;
    }
    try {
      const i = await request<{ familyName: string }>(
        "/invites/" + state.invite,
      );
      this.setData({ familyName: i.familyName, error: "" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async join() {
    this.setData({ busy: true });
    try {
      const f = await request<Family>(
        "/invites/" + state.invite + "/join",
        "POST",
      );
      invalidateFamilyCache();
      state.setInvite("");
      state.select(f);
      wx.switchTab({ url: "/pages/home/index" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    } finally {
      this.setData({ busy: false });
    }
  },
  back() {
    state.setInvite("");
    wx.redirectTo({ url: "/pages/mine/family/index" });
  },
});
