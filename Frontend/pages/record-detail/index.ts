import { familyRequest } from "../../services/api";
import {
  guard,
  style,
  formatTime,
  errorText,
  confirm,
  go,
} from "../../utils/page";
import type { RecordDto } from "../../typings/api";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    record: null as RecordDto | null,
    id: "",
    time: "",
    start: "",
    end: "",
    error: "",
    uiStyle: style(),
  },
  onLoad(q) {
    this.setData({ id: q.id ?? "" });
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
      const r = await familyRequest<RecordDto>("/records/" + this.data.id);
      this.setData({
        record: r,
        time: formatTime(r.occurredAt),
        start: r.startAt ? formatTime(r.startAt) : "",
        end: r.endAt ? formatTime(r.endAt) : "",
        error: "",
      });
    } catch (e) {
      this.setData({ record: null, error: errorText(e) });
    }
  },
  edit() {
    const r = this.data.record;
    if (r) go(`/pages/record-form/index?type=${r.type}&id=${r.id}`);
  },
  async remove() {
    if (
      !(await confirm(
        "删除记录",
        "删除后将同步更新家庭历史、统计及对应待办状态。",
      ))
    )
      return;
    try {
      await familyRequest("/records/" + this.data.id, "DELETE");
      if (getCurrentPages().length > 1)
        wx.navigateBack({
          fail: () => wx.switchTab({ url: "/pages/records/index" }),
        });
      else await wx.switchTab({ url: "/pages/records/index" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
});
