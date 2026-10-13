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
    if (!this.data.owner || this.data.familyArchived) return;
    wx.navigateTo({ url: "/pages/mine/baby-form/index?id=" + data(e, "id") });
  },
  add() {
    if (
      !this.data.owner ||
      this.data.familyArchived ||
      !this.data.multiBabySupported
    )
      return;
    wx.navigateTo({ url: "/pages/mine/baby-form/index" });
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
