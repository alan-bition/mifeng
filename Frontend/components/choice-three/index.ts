import { data, type Event } from "../../utils/page";
Component({
  properties: {
    options: { type: Array, value: [] },
    value: { type: String, value: "" },
    large: { type: Boolean, value: false },
    error: { type: Boolean, value: false },
    disabled: { type: Boolean, value: false },
  },
  methods: {
    choose(e: Event) {
      if (!this.data.disabled)
        this.triggerEvent("change", { value: data(e, "value") });
    },
  },
});
