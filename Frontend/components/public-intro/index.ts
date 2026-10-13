Component({
  properties: {
    uiStyle: { type: String, value: "" },
  },
  lifetimes: {
    attached() {
      wx.hideTabBar({ animation: false, fail: () => undefined });
    },
    detached() {
      wx.showTabBar({ animation: false, fail: () => undefined });
    },
  },
});
