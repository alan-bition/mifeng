Component({
  properties: {
    text: { type: String, value: "暂无记录" },
    action: { type: String, value: "" },
  },
  methods: {
    act() {
      this.triggerEvent("action");
    },
  },
});
