import {
  continueAfterLogin,
  nicknameOnboardingKey,
} from "../../services/login-flow";
import type { User } from "../../services/session";
import { state } from "../../services/session";
import { request } from "../../services/api";
import { authorization } from "../../services/wechat";
import { style, errorText, go } from "../../utils/page";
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
  ready: false,
  visible: false,
  onReady() {
    this.ready = true;
    if (this.visible && state.token) void this.resume();
  },
  onHide() {
    this.visible = false;
  },
  onShow() {
    this.visible = true;
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!preparePublicShare(this)) return;
    if (this.ready && state.token) void this.resume();
  },
  onLoad(q) {
    this.setData({ singlePage: entry.singlePage });
    if (entry.singlePage) return;
    if (q.share === "app") state.setInvite("");
    else if (q.invite) state.setInvite(q.invite);
  },
  resuming: false,
  async resume() {
    if (entry.singlePage || this.resuming || this.data.busy) return;
    this.resuming = true;
    try {
      if (
        state.user?.capabilities?.nicknameEdit &&
        wx.getStorageSync(nicknameOnboardingKey())
      ) {
        await wx.redirectTo({ url: "/pages/nickname/index?first=1" });
        return;
      }
      await continueAfterLogin();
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
        user: User;
      }>("/auth/login", "POST", authorizationPayload);
      state.login(r.token, r.user);
      if (r.isNewUser && r.user.capabilities?.nicknameEdit) {
        wx.setStorageSync(nicknameOnboardingKey(), true);
        await wx.redirectTo({ url: "/pages/nickname/index?first=1" });
        return;
      }
      await continueAfterLogin(r.isNewUser);
    } catch (e) {
      this.setData({ error: errorText(e) });
    } finally {
      this.setData({ busy: false });
    }
  },
});
