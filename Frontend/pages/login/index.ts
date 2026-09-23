import { state } from "../../services/session";
import { request } from "../../services/api";
import { authorization, WECHAT_MODE } from "../../services/wechat";
import { style, errorText, go } from "../../utils/page";
import type { Family } from "../../typings/api";
Page({
  data: {
    agreed: false,
    busy: false,
    error: "",
    production: WECHAT_MODE === "production",
    uiStyle: style(),
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
  },
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
  },
  onLoad(q) {
    if (q.invite) state.setInvite(q.invite);
    if (state.token) void this.resume();
  },
  async resume() {
    try {
      if (state.invite) {
        await request("/invites/" + state.invite);
        wx.redirectTo({ url: "/pages/invite/index" });
        return;
      }
      const result = await request<{ families: Family[] }>("/families");
      const saved = wx.getStorageSync("mifeng.family." + state.user?.id);
      const family =
        result.families.find((f) => f.id === saved && !f.archived) ??
        result.families.find((f) => !f.archived);
      state.select(family ?? null);
      if (family) wx.switchTab({ url: "/pages/home/index" });
      else if (wx.getStorageSync(`mifeng.setup.${state.user?.id}`))
        wx.redirectTo({ url: "/pages/setup/index" });
      else wx.redirectTo({ url: "/pages/mine/family/index" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  agreement(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ agreed: e.detail.value.length > 0, error: "" });
  },
  terms() {
    go("/pages/legal/index?type=terms");
  },
  privacy() {
    go("/pages/legal/index?type=privacy");
  },
  async login(e?: WechatMiniprogram.ButtonGetPhoneNumber) {
    if (!this.data.agreed) {
      this.setData({ error: "请先阅读并同意用户协议和隐私政策" });
      return;
    }
    if (this.data.busy) return;
    this.setData({ busy: true, error: "" });
    try {
      const authorizationPayload = await authorization(e?.detail?.code);
      const r = await request<{
        isNewUser: boolean;
        token: string;
        user: { id: string; nickname: string };
      }>("/auth/login", "POST", authorizationPayload);
      state.login(r.token, r.user);
      if (state.invite) {
        wx.redirectTo({ url: "/pages/invite/index" });
        return;
      }
      const fs = await request<{ families: Family[] }>("/families");
      const family =
        fs.families.find((f) => f.id === state.family?.id && !f.archived) ??
        fs.families.find((f) => !f.archived);
      state.select(family ?? null);
      if (family) wx.switchTab({ url: "/pages/home/index" });
      else if (
        r.isNewUser ||
        wx.getStorageSync(`mifeng.setup.${state.user?.id}`)
      )
        wx.redirectTo({ url: "/pages/setup/index" });
      else wx.redirectTo({ url: "/pages/mine/family/index" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    } finally {
      this.setData({ busy: false });
    }
  },
});
