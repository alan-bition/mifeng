import { data, type Event } from "../../utils/page";
Component({
  properties: {
    options: { type: Array, value: [] },
    value: { type: String, value: "" },
  },
  methods: {
    choose(e: Event) {
      this.triggerEvent("change", { value: data(e, "value") });
    },
  },
});
