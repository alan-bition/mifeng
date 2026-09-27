const DEFAULT_INTERVAL = 15_000;
const MIN_INTERVAL = 1_000;
type Listener = {
  fn: () => Promise<void>;
  interval: number;
  lastRun: number;
};
const listeners = new Map<() => Promise<void>, Listener>();
let timer: ReturnType<typeof setInterval> | undefined;
let running = false;
let requestedInterval = DEFAULT_INTERVAL;

function normalizeInterval(interval: number | undefined) {
  return Math.max(MIN_INTERVAL, Math.round(interval ?? DEFAULT_INTERVAL));
}

function clearTimer() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

function scheduleTimer() {
  clearTimer();
  if (!listeners.size) return;
  const interval = Math.min(
    requestedInterval,
    ...[...listeners.values()].map((listener) => listener.interval),
  );
  timer = setInterval(() => void refresh(), interval);
}

async function refresh() {
  if (running || !listeners.size) return;
  const now = Date.now();
  const due = [...listeners.values()].filter(
    (listener) => now - listener.lastRun >= listener.interval,
  );
  if (!due.length) return;
  running = true;
  due.forEach((listener) => {
    listener.lastRun = now;
  });
  try {
    await Promise.all(
      due.map((listener) => listener.fn().catch(() => undefined)),
    );
  } finally {
    running = false;
  }
}
export const realtime = {
  subscribe(fn: () => Promise<void>, options?: { interval?: number } | number) {
    const interval = typeof options === "number" ? options : options?.interval;
    listeners.set(fn, {
      fn,
      interval: normalizeInterval(interval),
      lastRun: Date.now(),
    });
    scheduleTimer();
    void fn().catch(() => undefined);
    return () => {
      listeners.delete(fn);
      if (!listeners.size) clearTimer();
      else scheduleTimer();
    };
  },
  start(interval = DEFAULT_INTERVAL) {
    requestedInterval = normalizeInterval(interval);
    if (!listeners.size) return;
    scheduleTimer();
    listeners.forEach((listener) => {
      listener.lastRun = 0;
    });
  },
  stop() {
    clearTimer();
  },
};
