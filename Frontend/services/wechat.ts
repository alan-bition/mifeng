// Explicit local external-capability adapter; real business requests always use api.ts.
import { WECHAT_MODE, WECHAT_SUBSCRIBE_TEMPLATE_ID } from "./config";

export { WECHAT_MODE };

export type AuthorizationPayload = {
  code: string;
  phoneCode: string;
  agreed: true;
};

/** Local-only identity picker used by the automated UI harness. */
export async function localAuthorization(): Promise<AuthorizationPayload> {
  const { tapIndex } = await wx.showActionSheet({
    itemList: [
      "本地模拟：妈妈",
      "本地模拟：爸爸",
      "本地模拟：奶奶",
      "本地模拟：姑姑",
      "本地模拟：新照护者",
      "模拟拒绝授权",
    ],
  });
  if (tapIndex === 5) throw new Error("已拒绝手机号授权，可重新授权");
  return {
    code: `local:${["mom", "dad", "grandma", "aunt", "new"][tapIndex]}`,
    phoneCode: "local-phone",
    agreed: true,
  };
}
function loginCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success: ({ code }) =>
        code ? resolve(code) : reject(new Error("微信登录凭证为空，请重试")),
      fail: () => reject(new Error("微信登录失败，请检查网络后重试")),
    });
  });
}

/** Starts the real login exchange after the getPhoneNumber callback. */
export async function authorization(
  phoneCode?: string,
): Promise<AuthorizationPayload> {
  if (WECHAT_MODE === "local") return localAuthorization();
  if (!phoneCode) throw new Error("请点击手机号授权后继续");
  return { code: await loginCode(), phoneCode, agreed: true };
}

/** Ask WeChat for the configured one-time reminder subscription. */
export async function subscribe(): Promise<boolean> {
  if (WECHAT_MODE === "local") {
    const r = await wx.showModal({
      title: "本地订阅消息模拟",
      content: "允许模拟接收提醒？本期不会发送真实微信消息。",
      confirmText: "允许模拟",
    });
    return r.confirm;
  }
  if (!WECHAT_SUBSCRIBE_TEMPLATE_ID)
    throw new Error("订阅模板尚未配置，请联系运营方");
  return new Promise((resolve, reject) => {
    wx.requestSubscribeMessage({
      tmplIds: [WECHAT_SUBSCRIBE_TEMPLATE_ID],
      success: (result) => {
        const status = result[WECHAT_SUBSCRIBE_TEMPLATE_ID];
        resolve(
          status === "accept" ||
            status === "acceptWithAlert" ||
            status === "acceptWithAudio" ||
            status === "acceptWithForcePush",
        );
      },
      fail: (result) => {
        if (result.errCode === 20004 || result.errCode === 20001) {
          resolve(false);
          return;
        }
        reject(new Error("订阅消息授权失败，请稍后重试"));
      },
    });
  });
}
