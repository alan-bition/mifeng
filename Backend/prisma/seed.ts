import "dotenv/config";
import { db } from "../src/services/database";
import { CareService } from "../src/services/care";
import { login } from "../src/services/auth";
import { clock, day } from "../src/lib/clock";
import { LocalWechat } from "../src/wechat/adapter";
import { randomUUID } from "node:crypto";
async function seed() {
  const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/mifeng_dev")
    throw new Error("Seed only supports mifeng_dev");
  const w = new LocalWechat(),
    s = new CareService(clock);
  const mom = await login("local:mom", "local-phone", clock, w);
  const dad = await login("local:dad", "local-phone", clock, w);
  const grandma = await login("local:grandma", "local-phone", clock, w);
  const aunt = await login("local:aunt", "local-phone", clock, w);
  let f = (await s.families(mom.user.id)).families.find((f) => !f.archived);
  if (!f)
    f = await s.createFamily(mom.user.id, {
      name: "甜甜的家",
      babyName: "甜甜",
      birthDate: "2026-08-01",
      defaultFormulaMl: 120,
      intentId: randomUUID(),
    });
  for (const user of [dad, grandma, aunt]) {
    if (!(await s.families(user.user.id)).families.some((x) => x.id === f.id)) {
      const i = await s.createInvite(mom.user.id, f.id);
      await s.join(user.user.id, i.code);
    }
  }
  let other = (await s.families(aunt.user.id)).families.find(
    (x) => x.creatorId === aunt.user.id,
  );
  if (!other)
    other = await s.createFamily(aunt.user.id, {
      name: "小满的家",
      babyName: "小满",
      birthDate: "2026-07-08",
      defaultFormulaMl: 100,
      intentId: randomUUID(),
    });
  const items = await s.items(mom.user.id, f.id);
  const supplement = items.find((i) => i.category === "supplement")!;
  const members = await s.members(mom.user.id, f.id);
  if (!(await s.plans(mom.user.id, f.id)).length)
    await s.savePlan(mom.user.id, f.id, supplement.id, {
      enabled: true,
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      time: "09:00",
      receivers: members.slice(0, 2).map((m) => m.id),
    });
  if (!(await s.records(mom.user.id, f.id, { limit: 1 })).records.length) {
    const at = new Date(clock.now().getTime() - 3600000).toISOString();
    await s.saveRecord(mom.user.id, f.id, {
      type: "formula_feed",
      occurredAt: at,
      amountMl: 120,
      note: "虚构演示数据",
      intentId: randomUUID(),
    });
    await s.saveRecord(dad.user.id, f.id, {
      type: "stool",
      occurredAt: at,
      stoolAmount: "一般",
      rashState: "未标记",
      note: "虚构演示数据",
      intentId: randomUUID(),
    });
  }
  console.log(
    `虚构数据已准备：两个家庭；北京时间 ${day(clock.now())}。重复运行不清空已有记录。`,
  );
}
seed().finally(() => db.$disconnect());
