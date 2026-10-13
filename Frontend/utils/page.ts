import { rememberCapabilities } from "../services/capabilities";
import { state } from "../services/session";
import { request, ApiError } from "../services/api";
import type { Family } from "../typings/api";
const FAMILY_CACHE_TTL = 15_000;
let familyCache:
  | {
      token: string;
      expiresAt: number;
      result: { canCreate: boolean; families: Family[] };
    }
  | undefined;

export function rememberFamilies(result: {
  canCreate?: boolean;
  families: Family[];
}) {
  familyCache = {
    token: state.token,
    expiresAt: Date.now() + FAMILY_CACHE_TTL,
    result: { ...result, canCreate: result.canCreate ?? false },
  };
  rememberCapabilities(result);
}

export function invalidateFamilyCache() {
  familyCache = undefined;
}

export type Event = WechatMiniprogram.CustomEvent;
export type InputEvent = WechatMiniprogram.Input;
export function value(e: Event) {
  return String((e.detail as { value: unknown }).value);
}
export function data(e: Event, key: string) {
  return String(e.currentTarget.dataset[key] ?? "");
}
export async function guard() {
  if (!state.token) {
    wx.reLaunch({ url: "/pages/login/index" });
    return false;
  }
  try {
    const now = Date.now();
    const cached =
      familyCache &&
      familyCache.token === state.token &&
      familyCache.expiresAt > now
        ? familyCache.result
        : await request<{ canCreate: boolean; families: Family[] }>(
            "/families",
          );
    if (cached !== familyCache?.result)
      familyCache = {
        token: state.token,
        expiresAt: now + FAMILY_CACHE_TTL,
        result: cached,
      };
    const result = cached;
    rememberCapabilities(result);
    const f =
      result.families.find((v) => v.id === state.family?.id) ??
      result.families.find((v) => !v.archived);
    if (!f) {
      invalidateFamilyCache();
      state.select(null);
      wx.reLaunch({ url: "/pages/mine/family/index" });
      return false;
    }
    state.select(f);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.code === "STALE") return false;
    const pages = getCurrentPages();
    pages[pages.length - 1]?.setData({ error: errorText(e), loading: false });
    await showError(e);
    return false;
  }
}
export function errorText(e: unknown) {
  return e instanceof Error ? e.message : "暂时无法完成，请重试";
}
export async function showError(e: unknown) {
  if (e instanceof ApiError && e.code === "STALE") return;
  if (e instanceof ApiError && e.code === "FAM_ACCESS") {
    invalidateFamilyCache();
    state.select(null);
    wx.reLaunch({ url: "/pages/mine/family/index" });
  }
  await wx.showToast({ title: errorText(e), icon: "none", duration: 2500 });
}
export function formatTime(iso: string) {
  const d = new Date(new Date(iso).getTime() + 8 * 3600000);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
}
export const today = () => formatTime(new Date().toISOString()).slice(0, 10);
export function duration(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export function style() {
  const font = wx.getAppBaseInfo().fontSizeSetting ?? 16;
  return `--font-factor:${Math.min(1.6, Math.max(1, font / 16))};`;
}
export async function confirm(title: string, content: string) {
  return (
    await wx.showModal({
      title,
      content,
      confirmText: "确认",
      cancelText: "取消",
    })
  ).confirm;
}
export const go = (url: string) => wx.navigateTo({ url });
