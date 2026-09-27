import { entry } from "./entry";

export const SHARE_TITLE = "蜜蜂智囊团｜和家人一起，记下宝宝的每一天";
export const SHARE_IMAGE = "/assets/share/friends.png";

export function shareApp() {
  return {
    title: SHARE_TITLE,
    path: "/pages/login/index?share=app",
    imageUrl: SHARE_IMAGE,
  };
}

export const publicShareHandlers = {
  onShareAppMessage: shareApp,
  onShareTimeline() {
    return {
      title: SHARE_TITLE,
      query: "share=app",
      imageUrl: "/assets/share/timeline.png",
    };
  },
};

export function preparePublicShare(page: {
  setData(data: { singlePage: boolean }): void;
}) {
  page.setData({ singlePage: entry.singlePage });
  if (entry.singlePage) return false;
  wx.showShareMenu({
    menus: ["shareAppMessage", "shareTimeline"],
    fail: () => undefined,
  });
  return true;
}
