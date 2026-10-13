import { go, type Event, data, formatTime } from "../../utils/page";
import type { RecordDto } from "../../typings/api";
type Row = RecordDto & { time: string; dateHeading: string; icon: string };
Component({
  properties: { records: { type: Array, value: [] }, groupByDate: Boolean },
  data: { rows: [] as Row[] },
  observers: {
    "records, groupByDate"(rs: RecordDto[], groupByDate: boolean) {
      let previousDate = "";
      const rows = rs.map((r) => {
        const time = formatTime(r.occurredAt);
        const date = time.slice(0, 10);
        const dateHeading = groupByDate && date !== previousDate ? date : "";
        previousDate = date;
        const icon =
          (
            {
              formula_feed: "baby-bottle",
              breast_feed: "heart-handshake",
              sleep: "moon-stars",
              stool: "diaper",
              diaper_rash: "diaper",
              temperature: "thermometer",
              supplement: "pill",
              care: "bath",
            } as Record<string, string>
          )[r.type] ?? "notebook";
        return {
          icon,
          ...r,
          time: groupByDate ? time.slice(11) : time,
          dateHeading,
        };
      });
      if (rows.length < this.data.rows.length) this.setData({ rows });
      else {
        const patch: Record<string, unknown> = {};
        rows.forEach((row, i) => {
          if (JSON.stringify(row) !== JSON.stringify(this.data.rows[i]))
            patch[`rows[${i}]`] = row;
        });
        if (Object.keys(patch).length) this.setData(patch);
      }
    },
  },
  methods: {
    open(e: Event) {
      go(`/pages/record-detail/index?id=${data(e, "id")}`);
    },
  },
});
