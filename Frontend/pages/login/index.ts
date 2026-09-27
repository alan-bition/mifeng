import { state } from "../../services/session";
import { request } from "../../services/api";
import { authorization } from "../../services/wechat";
import { style, errorText, go } from "../../utils/page";
import type { Family } from "../../typings/api";
import { entry } from "../../services/entry";
import { preparePublicShare, publicShareHandlers } from "../../services/share";
Page({
  ...publicShareHandlers,
  data: {
    singlePage: true,
    agreed: false,
    busy: false,
    error: "",
    uiStyle: style(),
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
  },
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!preparePublicShare(this)) return;
    if (state.token) void this.resume();
  },
  onLoad(q) {
    this.setData({ singlePage: entry.singlePage });
    if (entry.singlePage) return;
    if (q.share === "app") state.setInvite("");
    else if (q.invite) state.setInvite(q.invite);
  },
  resuming: false,
  async resume() {
    if (entry.singlePage || this.resuming) return;
    this.resuming = true;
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
    } finally {
      this.resuming = false;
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
  async login() {
    if (entry.singlePage) return;
    if (!this.data.agreed) {
      this.setData({ error: "请先阅读并同意用户协议和隐私政策" });
      return;
    }
    if (this.data.busy) return;
    this.setData({ busy: true, error: "" });
    try {
      const authorizationPayload = await authorization();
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
