import { familyRequest } from "../../services/api";
import { go, showError } from "../../utils/page";
import type { TodoDto } from "../../typings/api";
Component({
  properties: {
    todo: { type: Object, value: {} },
    readonly: { type: Boolean, value: false },
  },
  methods: {
    record() {
      const t = this.data.todo as TodoDto;
      go(`/pages/record-form/index?type=${t.category}&itemId=${t.itemId}`);
    },
    view() {
      const t = this.data.todo as TodoDto;
      go(`/pages/record-detail/index?id=${t.recordId}`);
    },
    async toggle() {
      try {
        const t = this.data.todo as TodoDto;
        await familyRequest(`/todos/${t.itemId}`, "PUT", {
          date: t.date,
          completed: !t.manual,
        });
        this.triggerEvent("changed");
      } catch (e) {
        await showError(e);
      }
    },
  },
});
