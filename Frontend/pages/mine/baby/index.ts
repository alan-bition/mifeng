import { familyRequest, ApiError } from "../../../services/api";
import { state } from "../../../services/session";
import {
  guard,
  style,
  value,
  data,
  errorText,
  today,
  type Event,
} from "../../../utils/page";
import type { Family } from "../../../typings/api";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    name: "",
    babyName: "",
    birthDate: "",
    amount: "",
    readonly: true,
    error: "",
    fieldErrors: {} as Record<string, string>,
    busy: false,
    maxDate: today(),
    uiStyle: style(),
  },
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!(await guard())) return;
    const f = state.family!;
    this.setData({
      name: f.name,
      babyName: f.babyName,
      birthDate: f.birthDate,
      amount: String(f.defaultFormulaMl),
      readonly: f.archived || f.ownerId !== state.user?.id,
    });
  },
  input(e: Event) {
    const field = data(e, "field");
    this.setData({ [field]: value(e), [`fieldErrors.${field}`]: "" });
  },
  async save() {
    if (this.data.readonly || this.data.busy) return;
    const fields: Record<string, string> = {};
    if (!this.data.name.trim() || this.data.name.trim().length > 30)
      fields.name = "请填写 1–30 字家庭名称";
    if (!this.data.babyName.trim() || this.data.babyName.trim().length > 20)
      fields.babyName = "请填写 1–20 字宝宝昵称";
    if (!this.data.birthDate || this.data.birthDate > today())
      fields.birthDate = "请选择不晚于今天的出生日期";
    const amount = Number(this.data.amount);
    if (!Number.isInteger(amount) || amount <= 0 || amount > 2000)
      fields.amount = "请填写 1–2000 毫升的整数";
    this.setData({ fieldErrors: fields, error: "" });
    if (Object.keys(fields).length) return;
    this.setData({ busy: true });
    try {
      const f = await familyRequest<Family>("", "PUT", {
        name: this.data.name,
        babyName: this.data.babyName,
        birthDate: this.data.birthDate,
        defaultFormulaMl: Number(this.data.amount),
      });
      state.select(f);
      await wx.showToast({ title: "已保存" });
    } catch (e) {
      const fieldErrors: Record<string, string> = {};
      if (e instanceof ApiError) {
        for (const [field, messages] of Object.entries(e.details)) {
          fieldErrors[field === "defaultFormulaMl" ? "amount" : field] =
            messages[0] ?? "请检查此项";
        }
      }
      this.setData({ error: errorText(e), fieldErrors });
    } finally {
      this.setData({ busy: false });
    }
  },
});
