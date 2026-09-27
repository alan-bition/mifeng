import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
});

it("REALTIME-01: 没有监听者时不启动轮询，有监听者时按间隔刷新", async () => {
  vi.useFakeTimers();
  const { realtime } = await import("../../Frontend/services/realtime.js");
  const refresh = vi.fn().mockResolvedValue(undefined);
  const unsubscribe = realtime.subscribe(refresh);

  await Promise.resolve();
  expect(refresh).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(14_999);
  expect(refresh).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(refresh).toHaveBeenCalledTimes(2);

  unsubscribe();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(refresh).toHaveBeenCalledTimes(2);
});
