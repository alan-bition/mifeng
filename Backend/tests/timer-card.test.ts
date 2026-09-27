import { afterEach, beforeEach, expect, it, vi } from "vitest";

type ComponentDefinition = {
  data: { display: string };
  observers: { timer(this: unknown, timer: unknown): void };
  lifetimes: { detached(this: unknown): void };
};

let definition: ComponentDefinition;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-25T00:00:00.000Z"));
  vi.stubGlobal("Component", (value: ComponentDefinition) => {
    definition = value;
  });
  const modulePath = "../../Frontend/components/timer-card/index.ts";
  await import(modulePath);
});

afterEach(() => {
  vi.useRealTimers();
});

it("TIMER-05: 计时卡每秒更新，属性同步后重新校准并在销毁后停止", () => {
  const host = {
    data: {
      timer: {
        id: "timer-1",
        elapsedSeconds: 10,
      },
    },
    setData(update: { display: string }) {
      definition.data.display = update.display;
    },
  } as unknown as {
    data: { timer: unknown };
    setData(update: { display: string }): void;
  };

  definition.observers.timer.call(host, host.data.timer);
  expect(definition.data.display).toBe("00:00:10");
  vi.advanceTimersByTime(1000);
  expect(definition.data.display).toBe("00:00:11");

  host.data.timer = { id: "timer-1", elapsedSeconds: 20 };
  definition.observers.timer.call(host, host.data.timer);
  expect(definition.data.display).toBe("00:00:20");

  definition.lifetimes.detached.call(host);
  vi.advanceTimersByTime(2000);
  expect(definition.data.display).toBe("00:00:20");
});
