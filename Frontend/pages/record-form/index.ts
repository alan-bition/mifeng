import { realtime } from "../../services/realtime";
import { familyRequest, intentId, ApiError } from "../../services/api";
import { state } from "../../services/session";
import {
  guard,
  style,
  value,
  data,
  formatTime,
  errorText,
  showError,
  type Event,
} from "../../utils/page";
import type {
  RecordBody,
  RecordDto,
  ItemDto,
  TimerDto,
} from "../../typings/api";
const labels: Record<string, string> = {
  formula_feed: "瓶喂",
  breast_feed: "亲喂",
  supplement: "补剂",
  temperature: "体温",
  stool: "大便",
  diaper_rash: "红屁屁",
  care: "护理",
  sleep: "睡眠",
};
const initial = () => ({
  date: formatTime(new Date().toISOString()).slice(0, 10),
  time: formatTime(new Date().toISOString()).slice(11),
  endDate: formatTime(new Date().toISOString()).slice(0, 10),
  endTime: formatTime(new Date().toISOString()).slice(11),
  amount: "120",
  temperature: "",
  stoolAmount: "一般",
  rashState: "未标记",
  itemId: "",
  note: "",
  intentId: intentId(),
});
Page({
  data: {
    type: "stool",
    label: "大便",
    icon: "diaper",
    form: initial(),
    id: "",
    version: 1,
    items: [] as ItemDto[],
    itemIndex: 0,
    timer: null as TimerDto | null,
    timed: false,
    manual: false,
    busy: false,
    error: "",
    fieldErrors: {} as Record<string, string>,
    uiStyle: style(),
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    stoolOptions: ["多", "一般", "少"],
    rashOptions: ["有", "无", "未标记"],
  },
  unsubscribe: null as (() => void) | null,
  draftTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (this.data.timed && state.family)
      this.unsubscribe = realtime.subscribe(() => this.refreshTimer());
  },
  onHide() {
    this.persist(true);
    this.unsubscribe?.();
    this.unsubscribe = null;
  },
  onUnload() {
    this.persist(true);
    this.unsubscribe?.();
  },
  async onLoad(q) {
    if (!(await guard())) return;
    if (state.family?.archived || state.baby?.archived) {
      wx.navigateBack();
      return;
    }
    const type = q.type ?? "stool";
    const timed = ["breast_feed", "sleep"].includes(type);
    this.setData({
      type,
      label: labels[type] ?? "照护",
      icon:
        (
          {
            formula_feed: "baby-bottle",
            breast_feed: "heart-handshake",
            temperature: "thermometer",
            supplement: "pill",
            care: "bath",
            sleep: "moon-stars",
          } as Record<string, string>
        )[type] ?? "diaper",
      id: q.id ?? "",
      timed,
      manual: !!q.id,
      form: {
        ...initial(),
        amount: String(
          state.baby?.defaultFormulaMl ?? state.family?.defaultFormulaMl ?? 120,
        ),
        itemId: q.itemId ?? "",
      },
      rashOptions:
        type === "diaper_rash" ? ["有", "无"] : ["有", "无", "未标记"],
    });
    wx.setNavigationBarTitle({ title: "记录" + this.data.label });
    try {
      const items = await familyRequest<ItemDto[]>("/items");
      const choices = items.filter((i) => i.category === type);
      this.setData({ items: choices });
      if (!this.data.form.itemId && choices[0])
        this.setData({ "form.itemId": choices[0].id });
      if (q.id) {
        const r = await familyRequest<RecordDto>("/records/" + q.id);
        this.setData({
          version: r.version,
          form: {
            ...initial(),
            date: formatTime(r.startAt ?? r.occurredAt).slice(0, 10),
            time: formatTime(r.startAt ?? r.occurredAt).slice(11),
            endDate: formatTime(r.endAt ?? r.occurredAt).slice(0, 10),
            endTime: formatTime(r.endAt ?? r.occurredAt).slice(11),
            amount: String(r.amountMl ?? ""),
            temperature: String(r.temperatureC ?? ""),
            stoolAmount: r.stoolAmount ?? "一般",
            rashState: r.rashState ?? "未标记",
            itemId: r.itemId ?? "",
            note: r.note,
          },
        });
      } else {
        const draft = wx.getStorageSync(state.draftKey(type)) as
          | ReturnType<typeof initial>
          | undefined;
        if (draft?.intentId) this.setData({ form: draft, manual: timed });
      }
      const saved = wx.getStorageSync(state.draftKey(type + (q.id ?? ""))) as
        | ReturnType<typeof initial>
        | undefined;
      if (saved?.intentId) this.setData({ form: saved });
      this.setData({
        itemIndex: Math.max(
          0,
          choices.findIndex((i) => i.id === this.data.form.itemId),
        ),
      });
      if (timed) {
        await this.refreshTimer();
        if (!this.unsubscribe)
          this.unsubscribe = realtime.subscribe(() => this.refreshTimer());
      }
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  persist(immediate = false) {
    if (this.draftTimer) clearTimeout(this.draftTimer);
    const save = () => {
      this.draftTimer = undefined;
      wx.setStorageSync(
        state.draftKey(this.data.type + this.data.id),
        this.data.form,
      );
    };
    if (immediate) save();
    else this.draftTimer = setTimeout(save, 250);
  },
  input(e: Event) {
    const field = data(e, "field");
    this.setData({ [`form.${field}`]: value(e), [`fieldErrors.${field}`]: "" });
    this.persist();
  },
  stool(e: Event) {
    this.setData({
      "form.stoolAmount": value(e),
      "fieldErrors.stoolAmount": "",
    });
    this.persist();
  },
  rash(e: Event) {
    this.setData({ "form.rashState": value(e), "fieldErrors.rashState": "" });
    this.persist();
  },
  item(e: Event) {
    const i = Number(value(e));
    this.setData({ itemIndex: i, "form.itemId": this.data.items[i]?.id ?? "" });
    this.persist();
  },
  manual() {
    this.setData({ manual: true });
  },
  async refreshTimer() {
    const list = await familyRequest<TimerDto[]>("/timers");
    this.setData({
      timer: list.find((t) => t.type === this.data.type) ?? null,
    });
  },
  async start() {
    try {
      await familyRequest("/timers", "POST", {
        type: this.data.type,
        babyId: state.baby?.id,
      });
      await this.refreshTimer();
    } catch (e) {
      await showError(e);
    }
  },
  async save() {
    if (this.data.busy) return;
    const f = this.data.form;
    const errors: Record<string, string> = {};
    if (
      this.data.type === "formula_feed" &&
      (!Number(f.amount) || Number(f.amount) > 2000)
    )
      errors.amount = "请填写 1–2000 毫升";
    if (
      this.data.type === "temperature" &&
      (Number(f.temperature) < 25 || Number(f.temperature) > 45)
    )
      errors.temperature = "请填写 25–45 ℃的有效数值";
    if (this.data.type === "stool" && !f.stoolAmount)
      errors.stoolAmount = "请选择大便量";
    if (this.data.type === "diaper_rash" && !["有", "无"].includes(f.rashState))
      errors.rashState = "请选择有或无";
    if (Object.keys(errors).length) {
      this.setData({ fieldErrors: errors });
      return;
    }
    this.persist(true);
    this.setData({ busy: true, error: "", fieldErrors: {} });
    try {
      const body: RecordBody = {
        babyId: state.baby?.id,
        type: this.data.type as RecordBody["type"],
        occurredAt: `${f.date}T${f.time}:00+08:00`,
        note: f.note,
        intentId: f.intentId,
        ...(this.data.id ? { version: this.data.version } : {}),
        ...(this.data.type === "formula_feed"
          ? { amountMl: Number(f.amount) }
          : {}),
        ...(this.data.type === "temperature"
          ? { temperatureC: Number(f.temperature) }
          : {}),
        ...(this.data.type === "stool"
          ? {
              stoolAmount: f.stoolAmount as "多" | "一般" | "少",
              rashState: f.rashState as "有" | "无" | "未标记",
            }
          : {}),
        ...(this.data.type === "diaper_rash"
          ? { rashState: f.rashState as "有" | "无" }
          : {}),
        ...(["care", "supplement"].includes(this.data.type)
          ? { itemId: f.itemId }
          : {}),
        ...(this.data.timed
          ? {
              startAt: `${f.date}T${f.time}:00+08:00`,
              endAt: `${f.endDate}T${f.endTime}:00+08:00`,
            }
          : {}),
      };
      await familyRequest(
        "/records" + (this.data.id ? "/" + this.data.id : ""),
        this.data.id ? "PUT" : "POST",
        body,
      );
      wx.removeStorageSync(state.draftKey(this.data.type + this.data.id));
      await wx.showToast({ title: "已保存", icon: "success" });
      wx.navigateBack({
        fail: () => wx.switchTab({ url: "/pages/records/index" }),
      });
    } catch (e) {
      const fieldErrors: Record<string, string> = {};
      if (e instanceof ApiError)
        for (const [k, v] of Object.entries(e.details)) {
          const alias: Record<string, string> = {
            amountMl: "amount",
            temperatureC: "temperature",
            occurredAt: "date",
            startAt: "date",
            endAt: "endDate",
          };
          fieldErrors[alias[k] ?? k] = v[0] ?? "请检查填写内容";
        }
      this.setData({ error: errorText(e), fieldErrors });
    } finally {
      this.setData({ busy: false });
    }
  },
  help() {
    wx.showModal({
      title: "填写说明",
      content:
        "按实际发生情况记录。大便量是主观选择，未标记不代表无红屁屁。这里不提供健康判断；如有疑虑，请咨询专业人员。",
      showCancel: false,
    });
  },
});
