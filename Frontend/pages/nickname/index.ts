import { state, type User } from "../../services/session";
import { request } from "../../services/api";
import { entry } from "../../services/entry";
import {
  continueAfterLogin,
  nicknameOnboardingKey,
} from "../../services/login-flow";
import { errorText, style } from "../../utils/page";
Page({
  data: {
    first: false,
    nickname: "",
    current: "",
    count: 0,
    agreed: false,
    busy: false,
    error: "",
    ready: false,
    nicknameReady: false,
    reviewPending: false,
    reviewFailed: false,
    uiStyle: style(),
    large: false,
  },
  token: "",
  alive: false,
  privacyRequest: null as Promise<boolean> | null,
  async onLoad(q) {
    this.alive = true;
    if (entry.singlePage || !state.token) {
      wx.switchTab({ url: "/pages/home/index" });
      return;
    }
    this.token = state.token;
    const first =
      q.first === "1" && !!wx.getStorageSync(nicknameOnboardingKey());
    this.setData({ first });
    try {
      const me = await request<User>("/auth/me");
      if (!this.valid()) return;
      state.updateUser(me, this.token);
      this.setData({
        current: me.nickname,
        nickname: first ? "" : me.nickname,
        count: first ? 0 : Array.from(me.nickname).length,
        ready: me.capabilities?.nicknameEdit === true,
      });
      if (!this.data.ready)
        this.setData({ error: "当前服务暂不支持修改昵称，可继续使用原昵称" });
    } catch (e) {
      if (this.valid()) this.setData({ error: errorText(e) });
    }
  },
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
  },
  onUnload() {
    this.alive = false;
  },
  valid() {
    return this.alive && !!this.token && this.token === state.token;
  },
  async privacyAuthorize() {
    if (this.privacyRequest) return this.privacyRequest;
    this.privacyRequest = (async () => {
      try {
        if (typeof wx.requirePrivacyAuthorize !== "function")
          throw new Error("请升级微信后使用昵称填写，也可暂时跳过");
        await wx.requirePrivacyAuthorize({});
        if (!this.valid()) return false;
        this.setData({ nicknameReady: true });
        return true;
      } catch {
        if (this.valid())
          this.setData({
            error: "未完成微信隐私同意，可暂时跳过，继续使用原昵称",
          });
        return false;
      } finally {
        this.privacyRequest = null;
      }
    })();
    return this.privacyRequest;
  },
  async focus() {
    if (!this.data.nicknameReady) await this.privacyAuthorize();
  },
  input(e: WechatMiniprogram.Input) {
    this.setData({
      nickname: e.detail.value,
      count: Array.from(e.detail.value.trim()).length,
      error: "",
      reviewFailed: false,
      reviewPending: wx.canIUse("input.bindnicknamereview"),
    });
  },
  review(
    e: WechatMiniprogram.CustomEvent<{ pass: boolean; timeout?: boolean }>,
  ) {
    const failed = !e.detail.pass || !!e.detail.timeout;
    this.setData({
      reviewPending: false,
      reviewFailed: failed,
      ...(failed
        ? {
            error: e.detail.timeout
              ? "微信昵称审核超时，请重新填写后重试"
              : "昵称未通过微信审核，请修改后重试",
          }
        : { error: "" }),
    });
  },
  agreement(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ agreed: e.detail.value.includes("nickname"), error: "" });
  },
  privacy() {
    wx.navigateTo({ url: "/pages/legal/index?type=privacy" });
  },
  async back() {
    if (!this.valid() || this.data.busy) return;
    if (this.data.first) {
      this.setData({ busy: true, error: "" });
      try {
        await continueAfterLogin(true);
        if (this.token === state.token)
          wx.removeStorageSync(nicknameOnboardingKey());
      } catch (e) {
        if (this.valid()) this.setData({ error: errorText(e) });
      } finally {
        if (this.valid()) this.setData({ busy: false });
      }
    } else
      wx.navigateBack({
        fail: () => wx.switchTab({ url: "/pages/mine/index" }),
      });
  },
  async save(
    e: WechatMiniprogram.CustomEvent<{ value: { nickname?: string } }>,
  ) {
    if (!this.valid() || !this.data.ready || this.data.busy) return;
    // Read the official form value after native nickname validation, not a stale input event.
    const raw = String(e.detail.value.nickname ?? "");
    const nickname = raw.trim();
    if (
      !nickname ||
      Array.from(nickname).length > 32 ||
      /[\u0000-\u001f\u007f-\u009f]/u.test(raw)
    ) {
      this.setData({ error: "请填写1–32个字符，不含换行或控制字符" });
      return;
    }
    if (!this.data.agreed) {
      this.setData({ error: "请先同意昵称的收集与使用，或暂时跳过" });
      return;
    }
    if (this.data.reviewPending || this.data.reviewFailed) {
      this.setData({
        error: this.data.reviewFailed
          ? "请修改昵称后重新审核"
          : "微信正在审核昵称，请稍后再保存",
      });
      return;
    }
    this.setData({ busy: true, error: "" });
    try {
      if (!(await this.privacyAuthorize()) || !this.valid()) return;
      const user = await request<User>("/auth/me", "POST", {
        nickname,
        nicknameConsent: true,
      });
      if (!this.valid() || !state.updateUser(user, this.token)) return;
      this.setData({ current: user.nickname });
      await wx.showToast({ title: "昵称已保存", icon: "success" });
      if (this.data.first) {
        await continueAfterLogin(true);
        if (this.token === state.token)
          wx.removeStorageSync(nicknameOnboardingKey());
      } else
        wx.navigateBack({
          fail: () => wx.switchTab({ url: "/pages/mine/index" }),
        });
    } catch (e) {
      if (this.valid()) this.setData({ error: errorText(e) });
    } finally {
      if (this.valid()) this.setData({ busy: false });
    }
  },
});
