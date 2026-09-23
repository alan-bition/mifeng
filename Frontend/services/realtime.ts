const listeners = new Set<() => Promise<void>>();
let timer: ReturnType<typeof setInterval> | undefined;
let running = false;
async function refresh() {
  if (running) return;
  running = true;
  try {
    await Promise.all([...listeners].map((fn) => fn().catch(() => undefined)));
  } finally {
    running = false;
  }
}
export const realtime = {
  subscribe(fn: () => Promise<void>) {
    listeners.add(fn);
    void fn().catch(() => undefined);
    return () => listeners.delete(fn);
  },
  start() {
    if (!timer) timer = setInterval(() => void refresh(), 2000);
    void refresh();
  },
  stop() {
    if (timer) clearInterval(timer);
    timer = undefined;
  },
};
