import { go, type Event, data } from "../../utils/page";
import type { RecordDto } from "../../typings/api";
import { formatTime } from "../../utils/page";
Component({
  properties: { records: { type: Array, value: [] } },
  data: { rows: [] as (RecordDto & { time: string })[] },
  observers: {
    records(rs: RecordDto[]) {
      this.setData({
        rows: rs.map((r) => ({ ...r, time: formatTime(r.occurredAt) })),
      });
    },
  },
  methods: {
    open(e: Event) {
      go(`/pages/record-detail/index?id=${data(e, "id")}`);
    },
  },
});
