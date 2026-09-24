import { afterEach, expect, it, vi } from "vitest";
import { ProductionWechat } from "../src/wechat/adapter";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function configure() {
  vi.stubEnv("WECHAT_APPID", "test-app");
  vi.stubEnv("WECHAT_APP_SECRET", "test-secret");
  vi.stubEnv("WECHAT_SUBSCRIBE_TEMPLATE_ID", "test-template");
  vi.stubEnv("WECHAT_MINIPROGRAM_STATE", "trial");
}

it("生产订阅消息匹配已选模板，体验版跳转不受 NODE_ENV 影响", async () => {
  configure();
  vi.stubEnv("NODE_ENV", "production");
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ access_token: "test-token", expires_in: 7200 }),
      ),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify({ errcode: 0 })));
  vi.stubGlobal("fetch", fetchMock);
  const result = await new ProductionWechat().send("member", "sent", {
    openid: "test-openid",
    itemName: "维生素 D",
    reminderTime: "2026-09-24 09:00",
    status: "请及时核对",
  });
  expect(result).toBe("sent");
  const payload = JSON.parse(fetchMock.mock.calls[1]![1].body);
  expect(payload).toMatchObject({
    miniprogram_state: "trial",
    data: {
      thing1: { value: "维生素 D" },
      thing4: { value: "请及时核对" },
      thing15: { value: "宝宝照护待办" },
      time23: { value: "2026-09-24 09:00" },
      phrase9: { value: "一般" },
    },
  });
  expect(Object.keys(payload.data)).toHaveLength(5);
});

it("拒绝无效的订阅消息跳转环境", () => {
  configure();
  vi.stubEnv("WECHAT_MINIPROGRAM_STATE", "invalid");
  expect(() => new ProductionWechat()).toThrow("WECHAT_MINIPROGRAM_STATE");
});

it("微信登录仅交换身份凭证，不申请手机号或返回 session_key", async () => {
  configure();
  const fetchMock = vi.fn().mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        openid: "wx-test-user",
        session_key: "private-session-key",
      }),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  const identity = await new ProductionWechat().login("single-use-code");
  expect(identity).toEqual({ openid: "wx-test-user", nickname: "微信用户" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const url = new URL(fetchMock.mock.calls[0]![0]);
  expect(url.pathname).toBe("/sns/jscode2session");
  expect(url.searchParams.get("js_code")).toBe("single-use-code");
  expect(JSON.stringify(identity)).not.toMatch(
    /phone|session_key|private-session-key/,
  );
});

it("无效微信凭证不会建立身份且不泄露微信错误细节", async () => {
  configure();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ errcode: 40029, errmsg: "private detail" }),
        ),
      ),
  );
  await expect(new ProductionWechat().login("bad-code")).rejects.toMatchObject({
    message: "微信授权失败，请重新授权",
  });
});
