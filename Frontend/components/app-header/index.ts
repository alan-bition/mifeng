Component({
  properties: {
    title: String,
    back: { type: Boolean, value: true },
    noNav: Boolean,
    uiStyle: String,
  },
  data: { statusHeight: 20, navHeight: 44, sideWidth: 96 },
  lifetimes: {
    attached() {
      const window = wx.getWindowInfo();
      const capsule = wx.getMenuButtonBoundingClientRect();
      const statusHeight = window.statusBarHeight || 20;
      this.setData({
        statusHeight,
        navHeight: Math.max(
          44,
          capsule.height + Math.max(0, capsule.top - statusHeight) * 2,
        ),
        sideWidth: Math.max(64, window.windowWidth - capsule.left + 8),
      });
    },
  },
  methods: {
    back() {
      if (getCurrentPages().length > 1)
        wx.navigateBack({
          fail: () => wx.switchTab({ url: "/pages/home/index" }),
        });
      else wx.switchTab({ url: "/pages/home/index" });
    },
  },
});
