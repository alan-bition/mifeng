import {
  LEGAL_DATA_RETENTION,
  LEGAL_OPERATOR_CONTACT,
  LEGAL_OPERATOR_NAME,
} from "../../services/config";
import { style } from "../../utils/page";

Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    title: "",
    uiStyle: style(),
    privacy: false,
    operatorName: LEGAL_OPERATOR_NAME,
    operatorContact: LEGAL_OPERATOR_CONTACT,
    dataRetention: LEGAL_DATA_RETENTION,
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
