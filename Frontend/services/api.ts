import { state } from "./session";
import { API_BASE } from "./config";
import { rememberCapabilities } from "./capabilities";
import { invalidateData } from "./data-version";
import { entry } from "./entry";
export const BASE_URL = API_BASE;
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public details: Record<string, string[]> = {},
  ) {
    super(message);
  }
}
export function request<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  data?: unknown,
): Promise<T> {
  // Timeline previews must never read authenticated business data or redirect.
  if (entry.singlePage)
    return Promise.reject(new ApiError("STALE", "朋友圈仅展示公开介绍"));
  const epoch = state.epoch;
  const token = state.token;
  return new Promise((resolve, reject) => {
    let task: WechatMiniprogram.RequestTask | undefined;
    task = wx.request({
      url: BASE_URL + path,
      method,
      data: data as WechatMiniprogram.IAnyObject,
      header: { Authorization: `Bearer ${state.token}` },
      timeout: 10000,
      success: (r) => {
        if (
          entry.singlePage ||
          epoch !== state.epoch ||
          token !== state.token
        ) {
          reject(new ApiError("STALE", "家庭已切换"));
          return;
        }
        if (r.statusCode >= 200 && r.statusCode < 300) {
          if (path === "/families" && method === "GET")
            rememberCapabilities(r.data as { families: unknown[] });
          if (method !== "GET") invalidateData();
          resolve(r.data as T);
          return;
        }
        const e = r.data as {
          code?: string;
          message?: string;
          details?: Record<string, string[]>;
        };
        if (r.statusCode === 401) {
          state.expire();
          if (
            !getCurrentPages()[getCurrentPages().length - 1]?.route.includes(
              "login",
            )
          )
            wx.navigateTo({ url: "/pages/login/index" });
        }
        reject(
          new ApiError(
            e.code ?? "SERVER_ERROR",
            e.message ?? "服务暂时不可用，请重试",
            e.details,
          ),
        );
      },
      fail: (error) => {
        if (
          entry.singlePage ||
          epoch !== state.epoch ||
          token !== state.token
        ) {
          reject(new ApiError("STALE", "家庭已切换"));
          return;
        }
        const errMsg = error?.errMsg ?? "";
        const isDomainError = /not in domain list|不在.*域名|合法域名/i.test(
          errMsg,
        );
        const isTlsError = /SSL|TLS|certificate|证书/i.test(errMsg);
        const isTimeout = /timeout|超时/i.test(errMsg);
        reject(
          new ApiError(
            isDomainError
              ? "WECHAT_DOMAIN"
              : isTlsError
                ? "TLS"
                : isTimeout
                  ? "TIMEOUT"
                  : "NETWORK",
            isDomainError
              ? "请先配置小程序 request 合法域名后再登录"
              : isTlsError
                ? "服务器安全连接失败，请稍后重试"
                : isTimeout
                  ? "服务器响应超时，输入已保留，请重试"
                  : "网络连接中断，输入已保留，请重试",
          ),
        );
      },
      complete: () => {
        if (task) state.untrack(task);
      },
    });
    state.track(task);
  });
}
export function familyRequest<T>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  data?: unknown,
) {
  if (!state.family)
    return Promise.reject(new ApiError("FAM_CONTEXT", "请先选择照护家庭"));
  let payload = data;
  if (
    data &&
    typeof data === "object" &&
    /^\/(records(?:\/[^/?]+)?|timers|items)$/.test(path.split("?")[0] ?? "") &&
    (method === "POST" || method === "PUT")
  ) {
    const { babyId: _previous, ...fields } = data as Record<string, unknown>;
    const supported = state.family.babies?.some((b) => b.id === state.baby?.id);
    payload =
      supported && state.baby?.id
        ? { ...fields, babyId: state.baby.id }
        : fields;
  }
  const scopedPath =
    state.baby?.id && !path.includes("babyId=")
      ? `${path}${path.includes("?") ? "&" : "?"}babyId=${encodeURIComponent(state.baby.id)}`
      : path;
  return request<T>(
    `/families/${state.family.id}${scopedPath}`,
    method,
    payload,
  ).catch((e: unknown) => {
    if (e instanceof ApiError && e.code === "FAM_ACCESS") {
      state.select(null);
      wx.reLaunch({ url: "/pages/mine/family/index" });
    }
    throw e;
  });
}
export const intentId = () =>
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
