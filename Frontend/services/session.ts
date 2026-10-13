import type { Baby, Family } from "../typings/api";
import { API_BASE } from "./config";
export type User = {
  id: string;
  nickname: string;
  nicknameCustomized?: boolean;
  capabilities?: { nicknameEdit?: boolean };
};
const SESSION_TARGET_KEY = "mifeng.session.target";
let token = "";
let user: User | null = null;
let family: Family | null = null;
let baby: Baby | null = null;
let epoch = 0;
let invite = "";
const requests = new Set<WechatMiniprogram.RequestTask>();
export const state = {
  get token() {
    return token;
  },
  get user() {
    return user;
  },
  get family() {
    return family;
  },
  get baby() {
    return baby;
  },
  get epoch() {
    return epoch;
  },
  get invite() {
    return invite;
  },
  setInvite(code: string) {
    invite = code;
  },
  track(t: WechatMiniprogram.RequestTask) {
    requests.add(t);
  },
  untrack(t: WechatMiniprogram.RequestTask) {
    requests.delete(t);
  },
  restore() {
    const target = wx.getStorageSync(SESSION_TARGET_KEY);
    if (target !== API_BASE) {
      wx.removeStorageSync("mifeng.session");
      wx.setStorageSync(SESSION_TARGET_KEY, API_BASE);
      token = "";
      user = null;
      family = null;
      baby = null;
      return;
    }
    const saved = wx.getStorageSync("mifeng.session") as {
      token?: string;
      user?: User;
    };
    if (saved?.token && saved.user) {
      this.login(saved.token, saved.user);
    } else {
      token = "";
      user = null;
      family = null;
      baby = null;
    }
  },
  login(t: string, u: User) {
    const previousUser = user?.id ?? wx.getStorageSync("mifeng.identity");
    if (previousUser && previousUser !== u.id) {
      this.clearDrafts();
      this.select(null);
    }
    token = t;
    user = u;
    wx.setStorageSync("mifeng.session", { token: t, user: u });
    wx.setStorageSync(SESSION_TARGET_KEY, API_BASE);
    wx.setStorageSync("mifeng.identity", u.id);
  },
  updateUser(next: User, expectedToken: string) {
    if (!token || token !== expectedToken || next.id !== user?.id) return false;
    user = next;
    wx.setStorageSync("mifeng.session", { token, user });
    return true;
  },
  clearDrafts() {
    for (const key of wx.getStorageInfoSync().keys)
      if (
        key.startsWith("mifeng.draft.") ||
        key.startsWith("mifeng.setup.") ||
        key.startsWith("mifeng.baby-form.")
      )
        wx.removeStorageSync(key);
  },
  select(f: Family | null) {
    const storedBabyId =
      f && user ? wx.getStorageSync(`mifeng.baby.${user.id}.${f.id}`) : "";
    const nextBaby = f
      ? (f.babies?.find((b) => b.id === storedBabyId) ??
        f.babies?.find((b) => !b.archived) ??
        f.babies?.[0] ??
        null)
      : null;
    const previous = wx.getStorageSync("mifeng.draft-context") as
      | { userId: string; familyId: string }
      | undefined;
    if (
      previous &&
      (previous.userId !== user?.id ||
        previous.familyId !== f?.id ||
        (previous as { babyId?: string }).babyId !== nextBaby?.id)
    )
      this.clearDrafts();
    if (family?.id !== f?.id || baby?.id !== nextBaby?.id) {
      epoch++;
      for (const r of requests) r.abort();
      requests.clear();
    }
    family = f;
    baby = nextBaby;
    if (f && user)
      wx.setStorageSync("mifeng.draft-context", {
        userId: user.id,
        familyId: f.id,
        babyId: baby?.id,
      });
    else wx.removeStorageSync("mifeng.draft-context");
    if (f && !f.archived && user)
      wx.setStorageSync("mifeng.family." + user.id, f.id);
    if (f && baby && user)
      wx.setStorageSync(`mifeng.baby.${user.id}.${f.id}`, baby.id);
  },
  selectBaby(id: string) {
    if (!family) return false;
    const next = family.babies?.find((b) => b.id === id);
    if (!next || next.id === baby?.id) return false;
    baby = next;
    epoch++;
    for (const r of requests) r.abort();
    requests.clear();
    if (user) {
      wx.setStorageSync(`mifeng.baby.${user.id}.${family.id}`, baby.id);
      wx.setStorageSync("mifeng.draft-context", {
        userId: user.id,
        familyId: family.id,
        babyId: baby.id,
      });
    }
    return true;
  },
  expire() {
    token = "";
    wx.removeStorageSync("mifeng.session");
    epoch++;
    for (const r of requests) r.abort();
    requests.clear();
  },
  logout() {
    this.clearDrafts();
    this.expire();
    family = null;
    baby = null;
    user = null;
  },
  draftKey(type: string) {
    return `mifeng.draft.${user?.id}.${family?.id}.${baby?.id ?? "default"}.${type}`;
  },
};
