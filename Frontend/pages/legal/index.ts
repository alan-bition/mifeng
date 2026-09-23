import { style } from "../../utils/page";
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    title: "",
    uiStyle: style(),
    privacy: false,
  },
  onShow() {
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
  },
  onLoad(q) {
    this.setData({
      title: q.type === "privacy" ? "隐私政策" : "用户协议",
      privacy: q.type === "privacy",
    });
  },
});
