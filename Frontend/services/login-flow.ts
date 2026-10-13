import { state } from "./session";
import { request } from "./api";
import { rememberFamilies } from "../utils/page";
import type { Family } from "../typings/api";
export const nicknameOnboardingKey = () =>
  `mifeng.nickname-onboarding.${state.user?.id}`;
export async function continueAfterLogin(first = false) {
  const token = state.token;
  if (state.invite) {
    await wx.redirectTo({ url: "/pages/invite/index" });
    return;
  }
  const result = await request<{ families: Family[] }>("/families");
  if (!state.token || token !== state.token) return;
  rememberFamilies(result);
  const saved = wx.getStorageSync("mifeng.family." + state.user?.id);
  const family =
    result.families.find((f) => f.id === saved && !f.archived) ??
    result.families.find((f) => !f.archived);
  state.select(family ?? null);
  if (family) await wx.switchTab({ url: "/pages/home/index" });
  else if (first || wx.getStorageSync(`mifeng.setup.${state.user?.id}`))
    await wx.redirectTo({ url: "/pages/setup/index" });
  else await wx.redirectTo({ url: "/pages/mine/family/index" });
}
