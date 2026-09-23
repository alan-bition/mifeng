import { fail } from "../lib/errors";
export interface WechatAdapter {
  login(
    code: string,
    phoneCode: string,
  ): Promise<{ openid: string; phone: string; nickname: string }>;
  send(
    memberId: string,
    outcome: string,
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
export function adapter(): WechatAdapter {
  if (process.env.WECHAT_MODE !== "local")
    throw new Error("真实微信适配未启用；本期只支持明确的 WECHAT_MODE=local");
  return new LocalWechat();
}
