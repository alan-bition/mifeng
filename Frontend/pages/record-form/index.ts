import { realtime } from "../../services/realtime";
import { familyRequest, intentId, ApiError } from "../../services/api";
import { serverCapabilities } from "../../services/capabilities";
import { invalidateData } from "../../services/data-version";
import {
  defaultMilk,
  milkMemoryKey,
  milkStep,
  rememberMilk,
  standardMilk,
} from "../../services/record-defaults";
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
  RecordSubmissionDto,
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
const initial = (at = new Date()) => {
  const now = formatTime(at.toISOString());
  return {
    date: now.slice(0, 10),
    time: now.slice(11),
    endDate: now.slice(0, 10),
    endTime: now.slice(11),
    amount: "120",
    temperature: "",
    stoolAmount: "一般",
    rashState: "未标记",
    itemId: "",
    note: "",
    intentId: intentId(),
  };
};
type TimeSources = { start: "auto" | "manual"; end: "auto" | "manual" };
type FormDraft = {
  schemaVersion: 2;
  form: ReturnType<typeof initial>;
  status: "draft" | "pending" | "saved";
  submitted?: RecordBody;
  recordId?: string;
  timeSources?: TimeSources;
  version?: number;
  versionConflict?: boolean;
};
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
    pending: false,
    legacyTime: false,
    timeSources: { start: "auto", end: "auto" } as TimeSources,
    sliderAmount: 120,
    milkCaption: "已填入常用奶量",
    nonstandardMilk: false,
    error: "",
    fieldErrors: {} as Record<string, string>,
    conflict: false,
    versionConflict: false,
    originalRecordId: "",
    originalTime: "",
    originalDeleted: false,
    savedRecordId: "",
    uiStyle: style(),
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    stoolOptions: ["多", "一般", "少"],
    rashOptions: ["有", "无", "未标记"],
  },
  unsubscribe: null as (() => void) | null,
  visible: false,
  initialized: false,
  saved: false,
  disposed: false,
  loadGeneration: 0,
  draftStatus: "draft" as FormDraft["status"],
  submitted: undefined as RecordBody | undefined,
  needsCheck: false,
  contextEpoch: -1,
  draftKey: "",
  milkKey: "",
  draftTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  onShow() {
    this.visible = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (this.initialized && this.data.timed && state.family)
      this.unsubscribe = realtime.subscribe(() => this.refreshTimer());
  },
  onHide() {
    this.visible = false;
    this.persist(true);
    this.unsubscribe?.();
    this.unsubscribe = null;
  },
  onUnload() {
    this.visible = false;
    this.persist(true);
    this.unsubscribe?.();
    this.disposed = true;
    this.loadGeneration++;
  },
  async onLoad(q) {
    const enteredForm = initial();
    const generation = ++this.loadGeneration;
    this.initialized = false;
    this.saved = false;
    this.disposed = false;
    this.draftStatus = "draft";
    this.submitted = undefined;
    this.needsCheck = false;
    if (this.draftTimer) clearTimeout(this.draftTimer);
    this.setData({
      pending: false,
      legacyTime: false,
      timeSources: { start: "auto", end: "auto" },
      busy: false,
      error: "",
      fieldErrors: {},
      conflict: false,
      originalRecordId: "",
      originalTime: "",
      originalDeleted: false,
      savedRecordId: "",
    });
    if (!(await guard()) || this.disposed || generation !== this.loadGeneration)
      return;
    if (state.family?.archived || state.baby?.archived) {
      wx.navigateBack();
      return;
    }
    const type = q.type ?? "stool";
    this.contextEpoch = state.epoch;
    this.draftKey = state.draftKey(type + (q.id ?? ""));
    const timed = ["breast_feed", "sleep"].includes(type);
    this.milkKey = milkMemoryKey();
    const milk = defaultMilk(this.milkKey);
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
        ...enteredForm,
        amount: String(milk.amount),
        itemId: q.itemId ?? "",
      },
      milkCaption: milk.remembered ? "已填入上次奶量" : "已填入常用奶量",
      rashOptions:
        type === "diaper_rash" ? ["有", "无"] : ["有", "无", "未标记"],
    });
    wx.setNavigationBarTitle({ title: "记录" + this.data.label });
    try {
      const items = ["supplement", "care"].includes(type)
        ? await familyRequest<ItemDto[]>("/items")
        : [];
      if (
        this.disposed ||
        generation !== this.loadGeneration ||
        state.epoch !== this.contextEpoch
      )
        return;
      const choices = items.filter((i) => i.category === type);
      this.setData({ items: choices });
      if (!this.data.form.itemId && choices[0])
        this.setData({ "form.itemId": choices[0].id });
      if (q.id) {
        const r = await familyRequest<RecordDto>("/records/" + q.id);
        if (
          this.disposed ||
          generation !== this.loadGeneration ||
          state.epoch !== this.contextEpoch
        )
          return;
        this.setData({
          timeSources: { start: "manual", end: "manual" },
          milkCaption: "本次记录奶量",
          version: r.version,
          form: {
            ...enteredForm,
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
      }
      const stored = wx.getStorageSync(this.draftKey) as
        | FormDraft
        | ReturnType<typeof initial>
        | undefined;
      if (stored) {
        const envelope =
          "schemaVersion" in stored && stored.schemaVersion === 2
            ? stored
            : undefined;
        const form = envelope?.form ?? (stored as ReturnType<typeof initial>);
        if (form?.intentId) {
          const restored = { ...this.data.form, ...form };
          const sources: TimeSources = {
            start: envelope?.timeSources?.start === "auto" ? "auto" : "manual",
            end: envelope?.timeSources?.end === "auto" ? "auto" : "manual",
          };
          if (!q.id && envelope?.status === "draft" && !envelope.submitted) {
            if (sources.start === "auto") {
              restored.date = enteredForm.date;
              restored.time = enteredForm.time;
            }
            if (sources.end === "auto") {
              restored.endDate = enteredForm.endDate;
              restored.endTime = enteredForm.endTime;
            }
          }
          this.draftStatus = envelope?.status ?? "pending";
          this.submitted = envelope?.submitted;
          this.needsCheck = !q.id && (!envelope || envelope.status !== "draft");
          this.setData({
            form: restored,
            manual: timed,
            timeSources: sources,
            legacyTime: !q.id && !envelope?.timeSources,
            milkCaption: "已恢复草稿奶量",
            pending: this.draftStatus !== "draft",
            ...(q.id
              ? {
                  version: envelope?.version ?? this.data.version,
                  versionConflict:
                    !!envelope?.versionConflict ||
                    !Number.isInteger(envelope?.version) ||
                    envelope?.version !== this.data.version,
                  originalRecordId: q.id,
                  error:
                    !Number.isInteger(envelope?.version) ||
                    envelope?.version !== this.data.version ||
                    envelope?.versionConflict
                      ? "编辑草稿需要核对最新记录。输入已保留，请核对后再保存。"
                      : "",
                }
              : {}),
          });
        }
      }
      this.setData({
        itemIndex: Math.max(
          0,
          choices.findIndex((i) => i.id === this.data.form.itemId),
        ),
      });
      this.syncMilk();
      this.initialized = true;
      if (this.needsCheck && serverCapabilities().recordSubmissionLookup) {
        this.setData({ busy: true });
        try {
          await this.checkSubmission();
        } finally {
          if (!this.disposed) this.setData({ busy: false });
        }
      }
      if (timed && this.visible) {
        if (!this.unsubscribe)
          this.unsubscribe = realtime.subscribe(() => this.refreshTimer());
      }
    } catch (e) {
      if (!this.disposed && state.epoch === this.contextEpoch)
        this.setData({ error: errorText(e) });
    }
  },
  persist(immediate = false) {
    if (this.draftTimer) clearTimeout(this.draftTimer);
    if (
      !this.initialized ||
      this.disposed ||
      this.saved ||
      state.epoch !== this.contextEpoch ||
      !this.draftKey
    )
      return;
    if (this.draftTimer) clearTimeout(this.draftTimer);
    const save = () => {
      this.draftTimer = undefined;
      if (this.disposed || this.saved || state.epoch !== this.contextEpoch)
        return;
      const draft: FormDraft = {
        schemaVersion: 2,
        form: this.data.form,
        status: this.draftStatus,
        submitted: this.submitted,
        timeSources: { ...this.data.timeSources },
        ...(this.data.id
          ? {
              version: this.data.version,
              versionConflict: this.data.versionConflict,
            }
          : {}),
      };
      wx.setStorageSync(this.draftKey, draft);
    };
    if (immediate) save();
    else this.draftTimer = setTimeout(save, 250);
  },
  input(e: Event) {
    if (this.data.busy || this.saved || this.data.pending) return;
    const field = data(e, "field");
    if (["date", "time"].includes(field))
      this.setData({ "timeSources.start": "manual", legacyTime: false });
    if (["endDate", "endTime"].includes(field))
      this.setData({ "timeSources.end": "manual" });
    this.setData({ [`form.${field}`]: value(e), [`fieldErrors.${field}`]: "" });
    this.persist();
  },
  syncMilk() {
    const amount = Number(this.data.form.amount);
    this.setData({
      sliderAmount: milkStep(Number.isFinite(amount) ? amount : 120),
      nonstandardMilk: !standardMilk(amount),
    });
  },
  changeMilk(amount: number, persist: boolean) {
    if (
      this.data.busy ||
      this.saved ||
      this.data.pending ||
      !Number.isFinite(amount)
    )
      return;
    const next = milkStep(amount);
    if (String(next) !== this.data.form.amount)
      this.setData({
        "form.amount": String(next),
        sliderAmount: next,
        nonstandardMilk: false,
        milkCaption: "本次奶量",
        "fieldErrors.amount": "",
      });
    if (persist) this.persist();
  },
  milkChanging(e: Event) {
    this.changeMilk(Number(value(e)), false);
  },
  milkChanged(e: Event) {
    this.changeMilk(Number(value(e)), true);
  },
  milkAdjust(e: Event) {
    this.changeMilk(this.data.sliderAmount + Number(data(e, "step")), true);
  },
  stool(e: Event) {
    if (this.data.busy || this.saved || this.data.pending) return;
    this.setData({
      "form.stoolAmount": value(e),
      "fieldErrors.stoolAmount": "",
    });
    this.persist();
  },
  rash(e: Event) {
    if (this.data.busy || this.saved || this.data.pending) return;
    this.setData({ "form.rashState": value(e), "fieldErrors.rashState": "" });
    this.persist();
  },
  item(e: Event) {
    if (this.data.busy || this.saved || this.data.pending) return;
    const i = Number(value(e));
    this.setData({ itemIndex: i, "form.itemId": this.data.items[i]?.id ?? "" });
    this.persist();
  },
  manual() {
    if (this.data.busy || this.saved || this.data.pending) return;
    this.setData({ manual: true });
  },
  async refreshTimer() {
    const epoch = state.epoch;
    const list = await familyRequest<TimerDto[]>("/timers");
    if (!this.visible || epoch !== state.epoch) return;
    this.setData({
      timer: list.find((t) => t.type === this.data.type) ?? null,
    });
  },
  async start() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await familyRequest("/timers", "POST", {
        type: this.data.type,
        babyId: state.baby?.id,
      });
      await this.refreshTimer();
    } catch (e) {
      await showError(e);
    } finally {
      this.setData({ busy: false });
    }
  },
  async resolveVersionConflict(e: Event) {
    if (this.data.busy || !this.data.id || !this.data.versionConflict) return;
    this.setData({ busy: true });
    try {
      const record = await familyRequest<RecordDto>("/records/" + this.data.id);
      if (this.disposed || !this.visible || state.epoch !== this.contextEpoch)
        return;
      const keep = data(e, "keep") === "true";
      const decision = await wx.showModal({
        title: "核对记录修改",
        content: keep
          ? "继续保存将以当前填写内容更新最新记录，请先查看原记录确认。"
          : "重新加载将替换当前填写内容。",
        confirmText: keep ? "保留输入" : "重新加载",
      });
      if (
        !decision.confirm ||
        this.disposed ||
        !this.visible ||
        state.epoch !== this.contextEpoch
      )
        return;
      if (!keep) {
        const f = this.data.form;
        this.setData({
          form: {
            ...f,
            date: formatTime(record.startAt ?? record.occurredAt).slice(0, 10),
            time: formatTime(record.startAt ?? record.occurredAt).slice(11),
            endDate: formatTime(record.endAt ?? record.occurredAt).slice(0, 10),
            endTime: formatTime(record.endAt ?? record.occurredAt).slice(11),
            amount: String(record.amountMl ?? ""),
            temperature: String(record.temperatureC ?? ""),
            stoolAmount: record.stoolAmount ?? "一般",
            rashState: record.rashState ?? "未标记",
            itemId: record.itemId ?? "",
            note: record.note,
          },
        });
      }
      this.setData({
        version: record.version,
        versionConflict: false,
        originalRecordId: record.id,
        originalTime: formatTime(record.occurredAt),
        error: "",
        pending: false,
      });
      this.syncMilk();
      this.setData({
        itemIndex: Math.max(
          0,
          this.data.items.findIndex(
            (item) => item.id === this.data.form.itemId,
          ),
        ),
      });
      this.persist(true);
    } catch (error) {
      if (!this.disposed && state.epoch === this.contextEpoch)
        this.setData({ error: errorText(error) });
    } finally {
      if (!this.disposed) this.setData({ busy: false });
    }
  },
  showConflict(record?: RecordDto, deleted = false) {
    this.setData({
      pending: false,
      conflict: true,
      originalRecordId: record?.id ?? "",
      originalTime: record ? formatTime(record.occurredAt) : "",
      originalDeleted: deleted,
      error: deleted
        ? "原提交对应的记录已删除，本次未新增记录"
        : "原提交已经保存，本次尚未新增记录。请查看原记录，或确认另存为新记录。",
    });
  },
  async checkSubmission() {
    const result = await familyRequest<RecordSubmissionDto>(
      "/record-submissions/" + this.data.form.intentId,
    );
    if (this.disposed || state.epoch !== this.contextEpoch) return false;
    this.needsCheck = false;
    if (result.status === "missing") {
      this.setData({ pending: false });
      return true;
    }
    this.showConflict(
      result.status === "saved" ? result.record : undefined,
      result.status === "deleted",
    );
    return false;
  },
  viewOriginal() {
    const id = this.data.originalRecordId || this.data.savedRecordId;
    if (id)
      wx.navigateTo({
        url: "/pages/record-detail/index?id=" + encodeURIComponent(id),
      });
    else {
      wx.setStorageSync("mifeng.records.tab", "history");
      wx.switchTab({ url: "/pages/records/index" });
    }
  },
  async saveAsNew() {
    if (this.data.busy || !this.data.conflict || this.data.id || this.disposed)
      return;
    this.setData({ busy: true });
    const decision = await wx.showModal({
      title: "新增另一笔记录？",
      content:
        "当前填写内容将保存为另一笔记录，原记录保持不变。请确认这是一次新的记录。",
      confirmText: "新增一笔",
    });
    if (this.disposed) return;
    this.setData({ busy: false });
    if (!decision.confirm || state.epoch !== this.contextEpoch) return;
    this.setData({
      pending: false,
      "form.intentId": intentId(),
      conflict: false,
      originalRecordId: "",
      originalTime: "",
      originalDeleted: false,
      error: "",
    });
    this.draftStatus = "draft";
    this.submitted = undefined;
    this.needsCheck = false;
    this.persist(true);
    await this.save();
  },
  async save() {
    if (this.data.versionConflict) return;
    if (
      this.data.busy ||
      !this.initialized ||
      this.disposed ||
      this.saved ||
      this.data.conflict
    )
      return;
    if (state.epoch !== this.contextEpoch) {
      this.setData({ error: "家庭或宝宝已切换，请重新打开记录页面" });
      return;
    }
    const f = { ...this.data.form };
    const errors: Record<string, string> = {};
    if (
      this.data.type === "formula_feed" &&
      (!Number.isInteger(Number(f.amount)) ||
        Number(f.amount) < 1 ||
        Number(f.amount) > 2000)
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
      if (
        !this.data.id &&
        this.needsCheck &&
        serverCapabilities().recordSubmissionLookup
      ) {
        if (!(await this.checkSubmission())) return;
      }
      // An uncertain request must be replayed unchanged on older servers.
      const payload =
        !this.data.id &&
        this.submitted &&
        !serverCapabilities().recordSubmissionLookup
          ? this.submitted
          : body;
      const replayChanged = JSON.stringify(payload) !== JSON.stringify(body);
      this.submitted = payload;
      this.draftStatus = "pending";
      this.setData({ pending: true });
      this.needsCheck = !this.data.id;
      this.persist(true);
      const key = this.draftKey;
      const record = await familyRequest<RecordDto>(
        "/records" + (this.data.id ? "/" + this.data.id : ""),
        this.data.id ? "PUT" : "POST",
        payload,
      );
      if (!record?.id) throw new Error("保存结果未能确认，输入已保留，请重试");
      if (replayChanged) {
        if (!this.disposed && state.epoch === this.contextEpoch)
          this.showConflict(record);
        return;
      }
      this.saved = true;
      this.draftStatus = "saved";
      if (this.draftTimer) clearTimeout(this.draftTimer);
      const stored = wx.getStorageSync(key) as
        | FormDraft
        | ReturnType<typeof initial>
        | undefined;
      const storedIntent =
        stored &&
        ("schemaVersion" in stored ? stored.form.intentId : stored.intentId);
      const storedForm =
        stored && ("schemaVersion" in stored ? stored.form : stored);
      if (
        storedIntent === f.intentId &&
        JSON.stringify(storedForm) === JSON.stringify(f)
      ) {
        // Persist a receipt before removing the draft, so interruption cannot revive it.
        wx.setStorageSync(key, {
          schemaVersion: 2,
          form: f,
          status: "saved",
          recordId: record.id,
        });
        wx.removeStorageSync(key);
      }
      invalidateData();
      if (this.disposed || state.epoch !== this.contextEpoch) return;
      if (!this.data.id && this.data.type === "formula_feed")
        rememberMilk(this.milkKey, record.amountMl);
      this.setData({ savedRecordId: record.id });
      await wx.showToast({ title: "已保存", icon: "success" });
      if (this.visible)
        wx.navigateBack({
          fail: () =>
            wx.redirectTo({
              url:
                "/pages/record-detail/index?id=" +
                encodeURIComponent(record.id),
            }),
        });
    } catch (e) {
      if (this.disposed || state.epoch !== this.contextEpoch) return;
      if (e instanceof ApiError && e.code === "REC_VERSION") {
        this.draftStatus = "draft";
        this.submitted = undefined;
        this.needsCheck = false;
        this.setData({
          pending: false,
          versionConflict: true,
          originalRecordId: this.data.id,
          error: "记录已被其他成员修改。输入已保留，请核对最新记录后再保存。",
        });
        this.persist(true);
        return;
      }
      if (
        e instanceof ApiError &&
        ["REC_INTENT_CHANGED", "REC_INTENT_DELETED"].includes(e.code)
      ) {
        this.showConflict(undefined, e.code === "REC_INTENT_DELETED");
        this.setData({
          originalRecordId: e.details.recordId?.[0] ?? "",
          originalTime: e.details.occurredAt?.[0]
            ? formatTime(e.details.occurredAt[0])
            : "",
        });
        return;
      }
      if (
        e instanceof ApiError &&
        ["VALIDATION", "REC_TIME", "REC_ITEM"].includes(e.code)
      ) {
        this.draftStatus = "draft";
        this.setData({ pending: false });
        this.submitted = undefined;
        this.needsCheck = false;
        this.persist(true);
      }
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
      if (!this.disposed) this.setData({ busy: false });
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
