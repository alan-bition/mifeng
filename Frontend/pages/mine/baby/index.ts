import { familyRequest } from "../../../services/api";
import { familyBabies } from "../../../services/family";
import { state } from "../../../services/session";
import {
  guard,
  style,
  value,
  data,
  errorText,
  today,
  confirm,
  invalidateFamilyCache,
  type Event,
} from "../../../utils/page";
import type { Baby, Family } from "../../../typings/api";

Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    babies: [] as Baby[],
    multiBabySupported: false,
    currentBabyId: "",
    editing: "",
    formOpen: false,
    name: "",
    birthDate: "",
    amount: "120",
    owner: false,
    familyArchived: false,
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
    await this.refresh();
  },
  async refresh() {
    try {
      // The multi-baby endpoint was added after the first production API.
      // The family response is enough to render both versions and avoids a
      // hard failure when an older server returns 404 for /babies.
      const family = await familyRequest<Family>("");
      const { babies, multiBabySupported } = familyBabies(family);
      state.select(family);
      this.setData({
        babies,
        multiBabySupported,
        currentBabyId: state.baby?.id ?? "",
        owner: family.ownerId === state.user?.id,
        familyArchived: family.archived,
        error: "",
      });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  edit(e: Event) {
    const id = data(e, "id");
    const baby = this.data.babies.find((item) => item.id === id);
    if (!baby || baby.archived || !this.data.owner || this.data.familyArchived)
      return;
    this.setData({
      editing: id,
      formOpen: true,
      name: baby.name,
      birthDate: baby.birthDate,
      amount: String(baby.defaultFormulaMl),
      fieldErrors: {},
      error: "",
    });
  },
  add() {
    if (!this.data.owner || this.data.familyArchived) return;
    this.setData({
      editing: "",
      formOpen: true,
      name: "",
      birthDate: "",
      amount: String(state.baby?.defaultFormulaMl ?? 120),
      fieldErrors: {},
      error: "",
    });
  },
  input(e: Event) {
    const field = data(e, "field");
    this.setData({ [field]: value(e), [`fieldErrors.${field}`]: "" });
  },
  close() {
    this.setData({
      formOpen: false,
      editing: "",
      name: "",
      birthDate: "",
      fieldErrors: {},
    });
  },
  async save() {
    if (!this.data.owner || this.data.familyArchived || this.data.busy) return;
    const fields: Record<string, string> = {};
    if (!this.data.name.trim() || this.data.name.trim().length > 20)
      fields.name = "请填写 1–20 字宝宝昵称";
    if (!this.data.birthDate || this.data.birthDate > today())
      fields.birthDate = "请选择不晚于今天的出生日期";
    const amount = Number(this.data.amount);
    if (!Number.isInteger(amount) || amount <= 0 || amount > 2000)
      fields.amount = "请填写 1–2000 毫升的整数";
    this.setData({ fieldErrors: fields, error: "" });
    if (Object.keys(fields).length) return;
    this.setData({ busy: true });
    try {
      const body = {
        name: this.data.name.trim(),
        birthDate: this.data.birthDate,
        defaultFormulaMl: amount,
        ...(this.data.editing ? { archived: false } : { intentId: cryptoId() }),
      };
      const editing = this.data.editing;
      const baby = editing
        ? await familyRequest<Baby>(`/babies/${editing}`, "PUT", body)
        : await familyRequest<Baby>("/babies", "POST", body);
      invalidateFamilyCache();
      await this.refresh();
      if (!editing) state.selectBaby(baby.id);
      this.setData({ formOpen: false, editing: "" });
      await wx.showToast({ title: "已保存", icon: "success" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    } finally {
      this.setData({ busy: false });
    }
  },
  async archive(e: Event) {
    if (!this.data.owner || this.data.familyArchived) return;
    const baby = this.data.babies.find((item) => item.id === data(e, "id"));
    if (!baby || baby.archived) return;
    if (
      !(await confirm(
        "归档宝宝",
        "归档后将停止新增记录、计时和提醒，但历史数据仍可查看。",
      ))
    )
      return;
    try {
      await familyRequest(`/babies/${baby.id}/archive`, "POST");
      invalidateFamilyCache();
      await this.refresh();
      const next = this.data.babies.find((item) => !item.archived);
      if (state.baby?.id === baby.id && next) {
        state.selectBaby(next.id);
        this.setData({ currentBabyId: next.id });
      }
      this.setData({ formOpen: false, editing: "" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
});

function cryptoId() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16;
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}
