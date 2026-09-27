import { familyRequest } from "../../../services/api";
import { subscribe } from "../../../services/wechat";
import { state } from "../../../services/session";
import {
  guard,
  style,
  errorText,
  value,
  data,
  type Event,
} from "../../../utils/page";
import type { Family, PlanDto, ItemDto, MemberDto } from "../../../typings/api";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    plans: [] as PlanDto[],
    items: [] as ItemDto[],
    members: [] as MemberDto[],
    owner: false,
    archived: false,
    stateBabyArchived: false,
    babies: [] as Family["babies"],
    currentBabyId: "",
    editing: "",
    selectedName: "",
    enabled: true,
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    time: "09:00",
    receivers: [] as string[],
    days: [
      { id: 1, label: "周一" },
      { id: 2, label: "周二" },
      { id: 3, label: "周三" },
      { id: 4, label: "周四" },
      { id: 5, label: "周五" },
      { id: 6, label: "周六" },
      { id: 7, label: "周日" },
    ],
    dayChecks: {} as Record<string, boolean>,
    receiverChecks: {} as Record<string, boolean>,
    error: "",
    fields: {} as Record<string, string>,
    busy: false,
    subscriptionBusy: false,
    subscribed: false,
    uiStyle: style(),
  },
  async onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (await guard()) await this.refresh();
  },
  async refresh() {
    try {
      const [plans, items, members] = await Promise.all([
        familyRequest<PlanDto[]>("/reminders"),
        familyRequest<ItemDto[]>("/items"),
        familyRequest<MemberDto[]>("/members"),
      ]);
      this.setData({
        plans,
        items,
        members,
        subscribed: !!members.find((m) => m.userId === state.user?.id)
          ?.subscribed,
        owner: state.family?.ownerId === state.user?.id,
        archived: !!state.family?.archived,
        stateBabyArchived: !!state.baby?.archived,
        babies: state.family?.babies ?? [],
        currentBabyId: state.baby?.id ?? "",
        error: "",
      });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  babyChange(e: Event) {
    const id = String(
      (e as unknown as { detail?: { id?: string } }).detail?.id ?? "",
    );
    if (!id || !state.selectBaby(id)) return;
    this.setData({
      plans: [],
      items: [],
      currentBabyId: id,
      stateBabyArchived: !!state.baby?.archived,
    });
    void this.refresh();
  },
  edit(e: Event) {
    const id = data(e, "id");
    const p = this.data.plans.find((p) => p.itemId === id);
    const receivers =
      p?.receivers ??
      this.data.members
        .filter((m) => m.userId === state.user?.id)
        .map((m) => m.id);
    const weekdays = p?.weekdays ?? [1, 2, 3, 4, 5, 6, 7];
    this.setData({
      fields: {},
      error: "",
      editing: id,
      selectedName: this.data.items.find((i) => i.id === id)?.name ?? "",
      enabled: p?.enabled ?? true,
      time: p?.time ?? "09:00",
      weekdays,
      receivers,
      dayChecks: Object.fromEntries(weekdays.map((v) => [v, true])),
      receiverChecks: Object.fromEntries(receivers.map((v) => [v, true])),
    });
  },
  enabled(e: WechatMiniprogram.SwitchChange) {
    this.setData({ enabled: e.detail.value });
  },
  time(e: Event) {
    this.setData({ time: value(e) });
  },
  weekdays(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({
      weekdays: e.detail.value.map(Number),
      "fields.weekdays": "",
    });
  },
  receivers(e: WechatMiniprogram.CheckboxGroupChange) {
    this.setData({ receivers: e.detail.value, "fields.receivers": "" });
  },
  close() {
    this.setData({ editing: "" });
  },
  async save() {
    if (this.data.archived || this.data.stateBabyArchived) return;
    const fields: Record<string, string> = {};
    if (!this.data.weekdays.length) fields.weekdays = "请至少选择一个星期";
    if (!this.data.receivers.length)
      fields.receivers = "请至少选择一位接收成员";
    this.setData({ fields });
    if (Object.keys(fields).length) return;
    this.setData({ busy: true, error: "" });
    try {
      await familyRequest("/reminders/" + this.data.editing, "PUT", {
        enabled: this.data.enabled,
        weekdays: this.data.weekdays,
        time: this.data.time,
        receivers: this.data.receivers,
      });
      this.setData({ editing: "" });
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    } finally {
      this.setData({ busy: false });
    }
  },
  async authorize() {
    if (this.data.archived || this.data.stateBabyArchived) return;
    if (this.data.subscriptionBusy) return;
    if (this.data.subscribed) {
      await wx.showToast({ title: "已授权接收提醒", icon: "none" });
      return;
    }
    this.setData({ subscriptionBusy: true, error: "" });
    try {
      const granted = await subscribe();
      if (!granted) {
        this.setData({ error: "你暂未开启订阅提醒，可稍后再次尝试" });
        return;
      }
      await familyRequest("/subscription", "PUT", {
        subscribed: true,
      });
      await this.refresh();
      await wx.showToast({ title: "已开启订阅提醒", icon: "success" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    } finally {
      this.setData({ subscriptionBusy: false });
    }
  },
  async add() {
    if (this.data.archived || this.data.stateBabyArchived || !this.data.owner)
      return;
    try {
      const r = await wx.showActionSheet({
        itemList: ["自定义补剂", "自定义护理"],
      });
      const name = await wx.showModal({
        title: "新增项目",
        editable: true,
        placeholderText: "填写项目名称",
      });
      if (!name.confirm || !name.content) return;
      await familyRequest("/items", "POST", {
        category: r.tapIndex === 0 ? "supplement" : "care",
        name: name.content,
      });
      await this.refresh();
    } catch (e) {
      if (String((e as { errMsg?: string }).errMsg ?? "").includes("cancel"))
        return;
      this.setData({ error: errorText(e) });
    }
  },
});
