import type { Family } from "../typings/api";
export type User = { id: string; nickname: string };
let token = "";
let user: User | null = null;
let family: Family | null = null;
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
    wx.setStorageSync("mifeng.identity", u.id);
  },
  clearDrafts() {
    for (const key of wx.getStorageInfoSync().keys)
      if (key.startsWith("mifeng.draft.") || key.startsWith("mifeng.setup."))
        wx.removeStorageSync(key);
  },
  select(f: Family | null) {
    const previous = wx.getStorageSync("mifeng.draft-context") as
      | { userId: string; familyId: string }
      | undefined;
    if (
      previous &&
      (previous.userId !== user?.id || previous.familyId !== f?.id)
    )
      this.clearDrafts();
    if (family?.id !== f?.id) {
      epoch++;
      for (const r of requests) r.abort();
      requests.clear();
    }
    family = f;
    if (f && user)
      wx.setStorageSync("mifeng.draft-context", {
        userId: user.id,
        familyId: f.id,
      });
    else wx.removeStorageSync("mifeng.draft-context");
    if (f && !f.archived && user)
      wx.setStorageSync("mifeng.family." + user.id, f.id);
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
    user = null;
  },
  draftKey(type: string) {
    return `mifeng.draft.${user?.id}.${family?.id}.${type}`;
  },
};
