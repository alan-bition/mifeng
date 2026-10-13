import { request, intentId, ApiError } from "../../services/api";
import { state } from "../../services/session";
import {
  style,
  value,
  data,
  errorText,
  today,
  invalidateFamilyCache,
  type Event,
} from "../../utils/page";
import type { Family } from "../../typings/api";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    name: "宝宝的家",
    babyName: "宝宝",
    birthDate: "",
    amount: "120",
    intentId: intentId(),
    busy: false,
    error: "",
    errors: {} as Record<string, string>,
    maxDate: today(),
    uiStyle: style(),
  },
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
  },
  onLoad() {
    if (!state.user) {
      wx.redirectTo({ url: "/pages/login/index" });
      return;
    }
    const draft = wx.getStorageSync(`mifeng.setup.${state.user.id}`) as {
      name: string;
      babyName: string;
      birthDate: string;
      amount: string;
      intentId: string;
    };
    if (draft) this.setData(draft);
    this.persist();
  },
  input(e: Event) {
    this.setData({ [data(e, "field")]: value(e) });
    this.persist();
  },
  persist() {
    const { name, babyName, birthDate, amount, intentId } = this.data;
    wx.setStorageSync(`mifeng.setup.${state.user?.id}`, {
      name,
      babyName,
      birthDate,
      amount,
      intentId,
    });
  },
  async save() {
    if (this.data.busy) return;
    this.persist();
    const errors: Record<string, string> = {};
    if (!this.data.babyName.trim() || this.data.babyName.trim().length > 20)
      errors.babyName = "请填写1–20字宝宝昵称";
    if (!this.data.birthDate || this.data.birthDate > today())
      errors.birthDate = "请选择不晚于今天的出生日期";
    if (
      Number(this.data.amount) <= 0 ||
      Number(this.data.amount) > 2000 ||
      !Number.isInteger(Number(this.data.amount))
    )
      errors.amount = "请填写 1–2000 毫升的整数";
    if (Object.keys(errors).length) {
      this.setData({ errors });
      return;
    }
    this.setData({ busy: true, error: "", errors: {} });
    try {
      const family = await request<Family>("/families", "POST", {
        name: `${this.data.babyName.trim()}的家`,
        babyName: this.data.babyName.trim(),
        birthDate: this.data.birthDate,
        defaultFormulaMl: Number(this.data.amount),
        intentId: this.data.intentId,
      });
      invalidateFamilyCache();
      state.select(family);
      wx.removeStorageSync(`mifeng.setup.${state.user?.id}`);
      wx.switchTab({ url: "/pages/home/index" });
    } catch (e) {
      const errors: Record<string, string> = {};
      if (e instanceof ApiError)
        for (const [k, v] of Object.entries(e.details))
          errors[k === "defaultFormulaMl" ? "amount" : k] = v[0] ?? "";
      this.setData({ error: errorText(e), errors });
    } finally {
      this.setData({ busy: false });
    }
  },
});
