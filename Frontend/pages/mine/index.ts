import { entry } from "../../services/entry";
import { preparePublicShare, publicShareHandlers } from "../../services/share";
import { state, type User } from "../../services/session";
import { familyRequest, request } from "../../services/api";
import {
  style,
  guard,
  go,
  confirm,
  type Event,
  data,
  errorText,
} from "../../utils/page";
import type { Family, PlanDto } from "../../typings/api";
Page({
  ...publicShareHandlers,
  onLoad() {
    this.setData({ singlePage: entry.singlePage });
  },
  data: {
    singlePage: true,
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    user: "",
    nicknameEditable: false,
    error: "",
    family: null as Family | null,
    babyCount: 0,
    babyName: "",
    defaultFormulaMl: 120,
    reminderSummary: "",
    uiStyle: style(),
  },
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!preparePublicShare(this)) return;
    if (!(await guard())) return;
    this.setData({
      error: "",
      user: state.user?.nickname ?? "",
      nicknameEditable: state.user?.capabilities?.nicknameEdit === true,
      family: state.family,
      babyCount: state.family?.babies?.length || 1,
      babyName: state.baby?.name ?? state.family?.babyName ?? "",
      defaultFormulaMl:
        state.baby?.defaultFormulaMl ?? state.family?.defaultFormulaMl ?? 120,
    });
    try {
      const token = state.token;
      const me = await request<User>("/auth/me");
      if (!state.updateUser(me, token)) return;
      this.setData({
        user: me.nickname,
        nicknameEditable: me.capabilities?.nicknameEdit === true,
      });
      const plans = await familyRequest<PlanDto[]>("/reminders");
      this.setData({
        reminderSummary:
          plans.filter((p) => p.enabled).length + " 项提醒已开启",
      });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  nickname() {
    if (this.data.nicknameEditable) go("/pages/nickname/index");
  },
  open(e: Event) {
    go("/pages/mine/" + data(e, "page") + "/index");
  },
  async logout() {
    if (!(await confirm("退出登录", "将清理本机草稿，家庭历史记录会保留。")))
      return;
    try {
      await request("/auth/logout", "POST");
    } catch {}
    state.logout();
    wx.reLaunch({ url: "/pages/login/index" });
  },
});
