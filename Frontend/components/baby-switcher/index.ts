Component({
  properties: {
    babies: { type: Array, value: [] },
    currentId: { type: String, value: "" },
  },
  data: {
    labels: [] as string[],
    index: 0,
  },
  observers: {
    babies(value: Array<{ id: string; name: string; archived: boolean }>) {
      const list = value ?? [];
      const index = Math.max(
        0,
        list.findIndex((item) => item.id === this.data.currentId),
      );
      this.setData({
        labels: list.map(
          (item) => `${item.name}${item.archived ? "（已归档）" : ""}`,
        ),
        index,
      });
    },
    currentId(value: string) {
      const list = (this.data.babies ?? []) as Array<{ id: string }>;
      const index = Math.max(
        0,
        list.findIndex((item) => item.id === value),
      );
      this.setData({ index });
    },
  },
  methods: {
    change(e: WechatMiniprogram.CustomEvent) {
      const index = Number(e.detail.value);
      const item = (this.data.babies as Array<{ id: string }>)[index];
      if (item) this.triggerEvent("change", { id: item.id });
    },
  },
});
