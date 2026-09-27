import { familyRequest } from "../../services/api";
import { confirm, showError, duration } from "../../utils/page";
import type { TimerDto } from "../../typings/api";

type TimerHost = {
  data: { timer?: TimerDto };
  setData: (data: { display: string }) => void;
};

type TimerRuntime = {
  baseSeconds: number;
  syncedAt: number;
  interval?: ReturnType<typeof setInterval>;
};

const runtimes = new WeakMap<object, TimerRuntime>();

function stopTicker(host: object) {
  const runtime = runtimes.get(host);
  if (runtime?.interval) clearInterval(runtime.interval);
  if (runtime) runtime.interval = undefined;
}

function syncTicker(host: TimerHost, incoming?: TimerDto) {
  stopTicker(host);
  const timer = incoming ?? host.data.timer;
  if (!timer?.id) {
    runtimes.delete(host);
    host.setData({ display: duration(0) });
    return;
  }

  const runtime: TimerRuntime = {
    baseSeconds: Math.max(0, timer.elapsedSeconds),
    syncedAt: Date.now(),
  };
  runtimes.set(host, runtime);
  host.setData({ display: duration(runtime.baseSeconds) });
  runtime.interval = setInterval(() => {
    const current = runtimes.get(host);
    const latest = host.data.timer;
    if (!current || !latest?.id) {
      stopTicker(host);
      return;
    }
    const seconds =
      current.baseSeconds + Math.floor((Date.now() - current.syncedAt) / 1000);
    host.setData({ display: duration(seconds) });
  }, 1000);
}

Component({
  properties: {
    timer: { type: Object, value: {} },
    readonly: { type: Boolean, value: false },
  },
  data: { busy: false, display: "00:00:00" },
  observers: {
    timer(t: TimerDto) {
      syncTicker(this as unknown as TimerHost, t);
    },
  },
  lifetimes: {
    attached() {
      syncTicker(this as unknown as TimerHost);
    },
    detached() {
      stopTicker(this as unknown as object);
    },
  },
  pageLifetimes: {
    hide() {
      stopTicker(this as unknown as object);
    },
    show() {
      syncTicker(this as unknown as TimerHost);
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
        stopTicker(this as unknown as object);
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
        stopTicker(this as unknown as object);
        this.triggerEvent("changed");
      } catch (e) {
        await showError(e);
      }
    },
  },
});
