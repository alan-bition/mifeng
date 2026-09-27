/** Runtime settings for the production-compatible WeChat build. */
export const API_BASE = "https://bttlove.cn/api";
export type WechatMode = "local" | "production";
export const WECHAT_MODE: WechatMode = "production";

/** One-time template ID configured in the WeChat console. */
export const WECHAT_SUBSCRIBE_TEMPLATE_ID =
  "mE2WOgID2FuV8hIv2miVQ_XylznvNHW5JWIhsFcyRcQ";

// Public developer designation and contact shown in the WeChat privacy guide.
export const LEGAL_OPERATOR_NAME = "蜜蜂智囊团小程序开发者";
export const LEGAL_OPERATOR_CONTACT = "1757134156@qq.com";
export const LEGAL_DATA_RETENTION =
  "除法律法规另有规定外，为实现处理目的所必要的最短时间";
