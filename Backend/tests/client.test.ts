/// <reference types="miniprogram-api-typings" />
import { beforeEach, it, expect, vi } from "vitest";
import { state } from "../../Frontend/services/session";
import { request, ApiError } from "../../Frontend/services/api";
import type { Family } from "../src/contracts";
const storage = new Map<string, unknown>();
type RequestMock = {
  success?: (
    response: Pick<
      WechatMiniprogram.RequestSuccessCallbackResult,
      "statusCode" | "data" | "header" | "cookies" | "errMsg"
    >,
  ) => void;
  fail?: (error: { errMsg: string }) => void;
};
let pending: RequestMock | undefined;
let aborted = 0;
const f = (id: string) =>
  ({
    id,
    name: "虚构家庭",
    babyName: "宝宝",
    birthDate: "2026-08-01",
    defaultFormulaMl: 120,
    ownerId: "user-a",
    creatorId: "user-a",
    archived: false,
    age: "1个月",
    mode: "formula_only",
  }) as Family;
beforeEach(() => {
  storage.clear();
  pending = undefined;
  aborted = 0;
  vi.stubGlobal("getCurrentPages", () => [{ route: "pages/home/index" }]);
  vi.stubGlobal("wx", {
    getStorageSync: (k: string) => storage.get(k),
    setStorageSync: (k: string, v: unknown) => storage.set(k, v),
    removeStorageSync: (k: string) => storage.delete(k),
    getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    request: (o: RequestMock) => {
      pending = o;
      return {
        abort: () => {
          aborted++;
        },
      };
    },
    navigateTo: vi.fn(),
    reLaunch: vi.fn(),
  });
  state.logout();
});
it("SAFE-04: 冷启动后同一用户重新授权保留原家庭业务草稿，切换家庭丢弃", () => {
  state.login("fictional-business-session", { id: "user-a", nickname: "妈妈" });
  state.select(f("family-a"));
  const key = state.draftKey("stool");
  storage.set(key, { note: "虚构草稿" });
  state.expire();
  state.restore();
  state.login("renewed-business-session", { id: "user-a", nickname: "妈妈" });
  state.select(f("family-a"));
  expect(storage.has(key)).toBe(true);
  state.select(f("family-b"));
  expect(storage.has(key)).toBe(false);
  state.select(f("family-a"));
  expect(storage.has(key)).toBe(false);
});
it("SAFE-04: 首次设置草稿绑定身份，不自动沿用给另一个用户", () => {
  state.login("session-a", { id: "user-a", nickname: "妈妈" });
  storage.set("mifeng.setup.user-a", { birthDate: "2026-08-01", amount: 120 });
  state.login("session-b", { id: "user-b", nickname: "爸爸" });
  expect(storage.has("mifeng.setup.user-a")).toBe(false);
});
it("FAM-07 SAFE-01: 切换家庭取消旧请求，迟到响应无法覆盖新家庭", async () => {
  state.login("session-a", { id: "user-a", nickname: "妈妈" });
  state.select(f("family-a"));
  const promise = request("/families/family-a/home");
  const check = expect(promise).rejects.toMatchObject({ code: "STALE" });
  state.select(f("family-b"));
  expect(aborted).toBe(1);
  pending?.success?.({
    statusCode: 200,
    data: { family: "family-a" },
    header: {},
    cookies: [],
    errMsg: "ok",
  });
  await check;
});
it("SAFE-01: 网络、业务、服务端与鉴权错误可区分，鉴权失效不清除草稿", async () => {
  state.login("session-a", { id: "user-a", nickname: "妈妈" });
  state.select(f("family-a"));
  const key = state.draftKey("formula_feed");
  storage.set(key, { amount: 120 });
  for (const [status, code] of [
    [400, "VALIDATION"],
    [500, "SERVER_ERROR"],
    [401, "AUTH_EXPIRED"],
  ] as const) {
    const p = request("/test");
    const expected = expect(p).rejects.toBeInstanceOf(ApiError);
    pending?.success?.({
      statusCode: status,
      data: { code, message: "测试错误" },
      header: {},
      cookies: [],
      errMsg: "ok",
    });
    await expected;
  }
  expect(storage.has(key)).toBe(true);
  const p = request("/test");
  const expected = expect(p).rejects.toMatchObject({ code: "NETWORK" });
  pending?.fail?.({ errMsg: "request:fail offline" });
  await expected;
  const domainRequest = request("/test");
  const domainError = expect(domainRequest).rejects.toMatchObject({
    code: "WECHAT_DOMAIN",
    message: "请先配置小程序 request 合法域名后再登录",
  });
  pending?.fail?.({
    errMsg: "request:fail https://bttlove.cn 不在以下 request 合法域名列表中",
  });
  await domainError;
});
