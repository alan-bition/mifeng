import { fail } from "../lib/errors";
export type ReminderMessage = {
  openid: string;
  itemName: string;
  reminderTime: string;
  status: string;
  page?: string;
};

type WxResponse = { errcode?: number; errmsg?: string };
type SessionResponse = WxResponse & { openid?: string; session_key?: string };
type PhoneResponse = WxResponse & {
  phone_info?: { phoneNumber?: string; purePhoneNumber?: string };
};

const wxError = (body: WxResponse, fallback: string) =>
  body.errcode && body.errcode !== 0
    ? `微信接口错误 ${body.errcode}`
    : fallback;

async function readWx<T extends WxResponse>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(8_000),
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const body = (await response.json()) as T;
  if (!response.ok || (body.errcode && body.errcode !== 0))
    throw new Error(wxError(body, `微信接口 HTTP ${response.status}`));
  return body;
}

export interface WechatAdapter {
  login(
    code: string,
    phoneCode: string,
  ): Promise<{ openid: string; phone: string; nickname: string }>;
  send(
    memberId: string,
    outcome: string,
    message?: ReminderMessage,
  ): Promise<"sent" | "failed" | "timeout" | "template_unavailable">;
}
export class LocalWechat implements WechatAdapter {
  calls: string[] = [];
  async login(code: string, phoneCode: string) {
    if (
      !/^local:(mom|dad|grandma|guest|aunt|new)$/.test(code) ||
      phoneCode !== "local-phone"
    )
      fail(401, "AUTH_WECHAT", "本地模拟授权失败");
    const key = code.slice(6);
    const names: Record<string, string> = {
      mom: "妈妈",
      dad: "爸爸",
      grandma: "奶奶",
      guest: "访客",
      aunt: "姑姑",
      new: "新照护者",
    };
    return {
      openid: `mock-${key}`,
      phone: `fictional-phone-${key}`,
      nickname: names[key] ?? "照护者",
    };
  }
  async send(memberId: string, outcome: string) {
    this.calls.push(memberId);
    return ["failed", "timeout", "template_unavailable"].includes(outcome)
      ? (outcome as "failed" | "timeout" | "template_unavailable")
      : ("sent" as const);
  }
}

export class ProductionWechat implements WechatAdapter {
  private accessToken: { value: string; expiresAt: number } | null = null;
  private readonly appId: string;
  private readonly appSecret: string;
  private readonly templateId: string;
  private readonly miniProgramState: "developer" | "trial" | "formal";

  constructor() {
    this.appId = required("WECHAT_APPID");
    this.appSecret = required("WECHAT_APP_SECRET");
    this.templateId = required("WECHAT_SUBSCRIBE_TEMPLATE_ID");
    const state = process.env.WECHAT_MINIPROGRAM_STATE ?? "trial";
    if (!["developer", "trial", "formal"].includes(state))
      throw new Error(
        "WECHAT_MINIPROGRAM_STATE 必须是 developer、trial 或 formal",
      );
    this.miniProgramState = state as "developer" | "trial" | "formal";
  }

  async login(code: string, phoneCode: string) {
    try {
      const session = await readWx<SessionResponse>(
        "https://api.weixin.qq.com/sns/jscode2session?" +
          new URLSearchParams({
            appid: this.appId,
            secret: this.appSecret,
            js_code: code,
            grant_type: "authorization_code",
          }).toString(),
      );
      if (!session.openid || !session.session_key)
        throw new Error("微信登录未返回有效身份");
      const token = await this.token();
      const phone = await readWx<PhoneResponse>(
        "https://api.weixin.qq.com/wxa/business/getuserphonenumber?access_token=" +
          encodeURIComponent(token),
        { method: "POST", body: JSON.stringify({ code: phoneCode }) },
      );
      const number =
        phone.phone_info?.purePhoneNumber ?? phone.phone_info?.phoneNumber;
      if (!number) throw new Error("微信未返回手机号");
      return { openid: session.openid, phone: number, nickname: "微信用户" };
    } catch {
      fail(401, "AUTH_WECHAT", "微信授权失败，请重新授权");
    }
  }

  async send(_memberId: string, _outcome: string, message?: ReminderMessage) {
    if (!message) return "failed" as const;
    try {
      const body = {
        touser: message.openid,
        template_id: this.templateId,
        page: message.page ?? "pages/home/index",
        miniprogram_state: this.miniProgramState,
        lang: "zh_CN",
        data: {
          thing1: { value: message.itemName.slice(0, 20) },
          thing4: { value: message.status.slice(0, 20) },
          thing15: { value: "宝宝照护待办" },
          time23: { value: message.reminderTime.slice(0, 16) },
          phrase9: { value: "一般" },
        },
      };
      await this.withToken((token) =>
        readWx<WxResponse>(
          "https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=" +
            encodeURIComponent(token),
          { method: "POST", body: JSON.stringify(body) },
        ),
      );
      return "sent" as const;
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      return /47003|43101|41028|41029|40037/.test(text)
        ? ("template_unavailable" as const)
        : ("failed" as const);
    }
  }

  private async withToken<T>(fn: (token: string) => Promise<T>) {
    try {
      return await fn(await this.token());
    } catch (error) {
      if (!(error instanceof Error) || !/40001|40014/.test(error.message))
        throw error;
      this.accessToken = null;
      return fn(await this.token());
    }
  }

  private async token() {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000)
      return this.accessToken.value;
    const body = await readWx<
      WxResponse & { access_token?: string; expires_in?: number }
    >(
      "https://api.weixin.qq.com/cgi-bin/token?" +
        new URLSearchParams({
          grant_type: "client_credential",
          appid: this.appId,
          secret: this.appSecret,
        }).toString(),
    );
    if (!body.access_token) throw new Error("微信未返回 access_token");
    this.accessToken = {
      value: body.access_token,
      expiresAt: Date.now() + (body.expires_in ?? 7_200) * 1_000,
    };
    return body.access_token;
  }
}

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} 未配置`);
  return value;
}

export function adapter(): WechatAdapter {
  if (process.env.WECHAT_MODE === "production") return new ProductionWechat();
  if (process.env.WECHAT_MODE === "local") return new LocalWechat();
  throw new Error("WECHAT_MODE 必须是 local 或 production");
}
