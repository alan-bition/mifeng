import "dotenv/config";
import { db } from "../Backend/src/services/database";
import { FixedClock } from "../Backend/src/lib/clock";
import { LocalWechat } from "../Backend/src/wechat/adapter";
import { login } from "../Backend/src/services/auth";
import { CareService } from "../Backend/src/services/care";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "54330" ||
    url.pathname !== "/mifeng_test"
  )
    throw new Error("UI fixture requires mifeng_test");
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Family" RESTART IDENTITY CASCADE',
  );
  const clock = new FixedClock("2026-09-21T10:02:00+08:00"),
    s = new CareService(clock),
    w = new LocalWechat();
  const mom = await login("local:mom", "local-phone", clock, w),
    dad = await login("local:dad", "local-phone", clock, w),
    aunt = await login("local:aunt", "local-phone", clock, w);
  const f = await s.createFamily(mom.user.id, {
    name: "甜甜的家",
    babyName: "甜甜",
    birthDate: "2026-08-01",
    defaultFormulaMl: 120,
    intentId: randomUUID(),
  });
  for (const u of [dad, aunt]) {
    const i = await s.createInvite(mom.user.id, f.id);
    await s.join(u.user.id, i.code);
  }
  const f2 = await s.createFamily(aunt.user.id, {
    name: "小满的家",
    babyName: "小满",
    birthDate: "2026-07-08",
    defaultFormulaMl: 100,
    intentId: randomUUID(),
  });
  const invitation = await s.createInvite(mom.user.id, f.id);
  const items = await s.items(mom.user.id, f.id);
  const supplement = items.find((i) => i.category === "supplement")!,
    care = items.find((i) => i.category === "care")!;
  const members = await s.members(mom.user.id, f.id);
  for (const item of [supplement, care])
    await s.savePlan(mom.user.id, f.id, item.id, {
      enabled: true,
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      time: "09:00",
      receivers: members.map((m) => m.id),
    });
  await s.check(mom.user.id, f.id, care.id, {
    date: "2026-09-21",
    completed: true,
  });
  for (const ml of [100, 120])
    await s.saveRecord(mom.user.id, f.id, {
      type: "formula_feed",
      amountMl: ml,
      occurredAt: "2026-09-21T08:00:00+08:00",
      note: "虚构测试夹具",
      intentId: randomUUID(),
    });
  await s.startTimer(mom.user.id, f.id, "breast_feed");
  await db.timer.updateMany({
    where: { familyId: f.id, status: "active" },
    data: { startedAt: new Date("2026-09-21T09:49:25+08:00") },
  });
  writeFileSync(
    "docs/reports/ui-fixture.json",
    JSON.stringify(
      {
        familyId: f.id,
        otherFamilyId: f2.id,
        ownerId: mom.user.id,
        memberId: dad.user.id,
        invitation: invitation.code,
        date: "2026-09-21",
        now: clock.value,
      },
      null,
      2,
    ),
  );
}
main().finally(() => db.$disconnect());
