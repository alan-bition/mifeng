import { familyRequest, intentId, ApiError } from "../../../services/api";
import { state } from "../../../services/session";
import { familyBabies } from "../../../services/family";
import {
  guard,
  style,
  value,
  data,
  errorText,
  today,
  invalidateFamilyCache,
  type Event,
} from "../../../utils/page";
import type { Baby, Family } from "../../../typings/api";
Page({
  data: {
    id: "",
    name: "",
    birthDate: "",
    amount: "120",
    intentId: "",
    ready: false,
    busy: false,
    error: "",
    fields: {} as Record<string, string>,
    maxDate: today(),
    uiStyle: style(),
    large: false,
  },
  context: "",
  draft: "",
  async onLoad(q) {
    if (!(await guard())) return;
    const family = state.family!;
    if (
      family.ownerId !== state.user?.id ||
      family.archived ||
      !familyBabies(family).multiBabySupported
    ) {
      this.setData({ error: "当前家庭不支持此操作或你没有管理权限" });
      return;
    }
    this.context = `${family.id}:${state.user?.id}`;
    const baby = q.id ? family.babies.find((b) => b.id === q.id) : undefined;
    if (q.id && (!baby || baby.archived)) {
      this.setData({ error: "宝宝不存在或已归档" });
      return;
    }
    this.draft = `mifeng.baby-form.${state.user?.id}.${family.id}.${q.id || "new"}`;
    const draft = wx.getStorageSync(this.draft) as
      | Partial<typeof this.data>
      | undefined;
    this.setData({
      id: q.id ?? "",
      name: baby?.name ?? "",
      birthDate: baby?.birthDate ?? "",
      amount: String(baby?.defaultFormulaMl ?? 120),
      intentId: intentId(),
      ...(draft?.intentId
        ? {
            name: draft.name,
            birthDate: draft.birthDate,
            amount: draft.amount,
            intentId: draft.intentId,
          }
        : {}),
      ready: true,
    });
    this.persist();
  },
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
  },
  input(e: Event) {
    const field = data(e, "field");
    this.setData({ [field]: value(e), [`fields.${field}`]: "" });
    this.persist();
  },
  persist() {
    if (this.draft) {
      const { name, birthDate, amount, intentId } = this.data;
      wx.setStorageSync(this.draft, { name, birthDate, amount, intentId });
    }
  },
  back() {
    wx.navigateBack({
      fail: () => wx.redirectTo({ url: "/pages/mine/baby/index" }),
    });
  },
  async save() {
    if (!this.data.ready || this.data.busy) return;
    if (this.context !== `${state.family?.id}:${state.user?.id}`) {
      this.setData({ error: "家庭已切换，请重新打开宝宝档案" });
      return;
    }
    const fields: Record<string, string> = {};
    if (!this.data.name.trim() || this.data.name.trim().length > 20)
      fields.name = "请填写1–20字宝宝昵称";
    if (!this.data.birthDate || this.data.birthDate > today())
      fields.birthDate = "请选择不晚于今天的出生日期";
    const amount = Number(this.data.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 2000)
      fields.amount = "请填写1–2000毫升的整数";
    this.setData({ fields, error: "" });
    if (Object.keys(fields).length) return;
    this.persist();
    this.setData({ busy: true });
    try {
      const baby = await familyRequest<Baby>(
        this.data.id ? `/babies/${this.data.id}` : "/babies",
        this.data.id ? "PUT" : "POST",
        {
          name: this.data.name.trim(),
          birthDate: this.data.birthDate,
          defaultFormulaMl: amount,
          ...(this.data.id
            ? { archived: false }
            : { intentId: this.data.intentId }),
        },
      );
      invalidateFamilyCache();
      state.select(await familyRequest<Family>(""));
      if (!this.data.id) state.selectBaby(baby.id);
      wx.removeStorageSync(this.draft);
      this.draft = "";
      await wx.showToast({ title: "已保存", icon: "success" });
      this.back();
    } catch (e) {
      const fields: Record<string, string> = {};
      if (e instanceof ApiError)
        for (const [k, v] of Object.entries(e.details))
          fields[k === "defaultFormulaMl" ? "amount" : k] = v[0] ?? "";
      this.setData({ error: errorText(e), fields });
    } finally {
      this.setData({ busy: false });
    }
  },
});
