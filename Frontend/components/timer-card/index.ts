import { familyRequest } from "../../services/api";
import { confirm, showError, duration } from "../../utils/page";
import type { TimerDto } from "../../typings/api";
Component({
  properties: {
    timer: { type: Object, value: {} },
    readonly: { type: Boolean, value: false },
  },
  data: { busy: false, display: "00:00:00" },
  observers: {
    timer(t: TimerDto) {
      this.setData({ display: duration(t.elapsedSeconds) });
    },
  },
  methods: {
    async finish() {
      if (this.data.busy) return;
      this.setData({ busy: true });
      try {
        const t = this.data.timer as TimerDto;
        await familyRequest(`/timers/${t.id}/finish`, "POST", {
          version: t.version,
        });
        this.triggerEvent("changed");
      } catch (e) {
        await showError(e);
      } finally {
        this.setData({ busy: false });
      }
    },
    async cancel() {
      if (!(await confirm("取消计时", "将丢弃未完成计时，不生成照护记录。")))
        return;
      try {
        const t = this.data.timer as TimerDto;
        await familyRequest(`/timers/${t.id}/cancel`, "POST", {
          version: t.version,
        });
        this.triggerEvent("changed");
      } catch (e) {
        await showError(e);
      }
    },
  },
});
