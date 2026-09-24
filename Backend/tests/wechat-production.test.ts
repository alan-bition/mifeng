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
