const DEFAULT_INTERVAL = 15_000;
const MIN_INTERVAL = 1_000;
type Listener = {
  fn: () => Promise<void>;
  interval: number;
  lastRun: number;
};
const listeners = new Map<() => Promise<void>, Listener>();
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let paused = false;
let requestedInterval = DEFAULT_INTERVAL;

function normalizeInterval(interval: number | undefined) {
  return Math.max(MIN_INTERVAL, Math.round(interval ?? DEFAULT_INTERVAL));
}

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = undefined;
}

function scheduleTimer() {
  clearTimer();
  if (paused || !listeners.size || running) return;
  const now = Date.now();
  const delay = Math.max(
    1,
    Math.min(
      requestedInterval,
      ...[...listeners.values()].map(
        (listener) => listener.lastRun + listener.interval - now,
      ),
    ),
  );
  timer = setTimeout(() => void refresh(), delay);
}

async function refresh() {
  if (paused || running || !listeners.size) return;
  const now = Date.now();
  const due = [...listeners.values()].filter(
    (listener) => now - listener.lastRun >= listener.interval,
  );
  if (!due.length) {
    scheduleTimer();
    return;
  }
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
    scheduleTimer();
  }
}

export const realtime = {
  subscribe(fn: () => Promise<void>, options?: { interval?: number } | number) {
    const interval = typeof options === "number" ? options : options?.interval;
    listeners.set(fn, {
      fn,
      interval: normalizeInterval(interval),
      lastRun: 0,
    });
    void refresh();
    return () => {
      listeners.delete(fn);
      if (!listeners.size) clearTimer();
      else scheduleTimer();
    };
  },
  start(interval = DEFAULT_INTERVAL) {
    paused = false;
    requestedInterval = normalizeInterval(interval);
    if (!listeners.size) return;
    listeners.forEach((listener) => {
      listener.lastRun = 0;
    });
    void refresh();
  },
  stop() {
    paused = true;
    clearTimer();
  },
};
