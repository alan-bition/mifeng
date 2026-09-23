Component({
  methods: {
    async open(title: string, content: string) {
      const r = await wx.showModal({
        title,
        content,
        confirmText: "确认",
        cancelText: "取消",
      });
      this.triggerEvent(r.confirm ? "confirm" : "cancel");
      return r.confirm;
    },
  },
});
