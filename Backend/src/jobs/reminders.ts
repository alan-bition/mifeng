import { db, transaction } from "../services/database";
import { CareService } from "../services/care";
import { day, weekday, localTime, type Clock } from "../lib/clock";
import type { WechatAdapter } from "../wechat/adapter";
// A durable claim is saved before an external send. A crash leaves 'timeout', never an automatic retry.
export async function runReminders(clock: Clock, wechat: WechatAdapter) {
  const service = new CareService(clock);
  const date = day(clock.now());
  const plans = await db.reminderPlan.findMany({
    where: {
      enabled: true,
      weekdays: { has: weekday(date) },
      time: { lte: localTime(clock.now()) },
      item: { family: { archivedAt: null }, baby: { archivedAt: null } },
    },
    include: { item: true },
  });
  for (const candidate of plans) {
    const round = await transaction(candidate.item.familyId, async (tx) => {
      const plan = await tx.reminderPlan.findUnique({
        where: { id: candidate.id },
        include: { item: { include: { family: true, baby: true } } },
      });
      if (
        !plan ||
        !plan.enabled ||
        plan.item.family.archivedAt ||
        plan.item.baby.archivedAt ||
        !plan.weekdays.includes(weekday(date)) ||
        plan.time > localTime(clock.now())
      )
        return null;
      if (
        await tx.reminderRound.findUnique({
          where: { itemId_date: { itemId: plan.itemId, date } },
        })
      )
        return null;
      const done = await service.completion(tx, plan.itemId, date);
      return tx.reminderRound.create({
        data: {
          itemId: plan.itemId,
          date,
          receivers: plan.receivers,
          status: done.state === "pending" ? "sending" : "skipped_done",
          createdAt: clock.now(),
        },
      });
    });
    if (!round || round.status !== "sending") continue;
    for (const memberId of round.receivers) {
      await transaction(candidate.item.familyId, async (tx) => {
        const family = await tx.family.findUniqueOrThrow({
          where: { id: candidate.item.familyId },
        });
        const member = await tx.member.findFirst({
          where: { id: memberId, familyId: family.id, status: "active" },
        });
        const done = await service.completion(tx, round.itemId, date);
        const status =
          family.archivedAt || done.state !== "pending"
            ? "skipped_done"
            : !member?.subscribed
              ? "skipped_unauthorized"
              : "timeout";
        await tx.delivery.create({
          data: {
            roundId: round.id,
            memberId,
            status,
            attemptedAt: clock.now(),
          },
        });
      });
      // Recheck qualification immediately before send while holding the same family lock as member removal.
      await transaction(candidate.item.familyId, async (tx) => {
        const log = await tx.delivery.findUniqueOrThrow({
          where: { roundId_memberId: { roundId: round.id, memberId } },
        });
        if (log.status !== "timeout") return;
        const member = await tx.member.findUnique({
          where: { id: memberId },
          include: { user: true },
        });
        const family = await tx.family.findUniqueOrThrow({
          where: { id: candidate.item.familyId },
        });
        const currentPlan = await tx.reminderPlan.findUnique({
          where: { itemId: round.itemId },
          include: { item: { include: { baby: true } } },
        });
        if (
          !currentPlan?.enabled ||
          currentPlan.item.baby.archivedAt ||
          !member?.subscribed ||
          member.status !== "active" ||
          family.archivedAt
        ) {
          await tx.delivery.update({
            where: { id: log.id },
            data: { status: "skipped_unauthorized" },
          });
          return;
        }
        let status = "failed";
        try {
          status = await Promise.race([
            wechat.send(memberId, member.sendOutcome, {
              openid: member.user.openid,
              itemName: candidate.item.name,
              reminderTime: `${date} ${candidate.time}`,
              status: "请及时核对",
            }),
            new Promise<"timeout">((resolve) => {
              const timer = setTimeout(() => resolve("timeout"), 3000);
              timer.unref();
            }),
          ]);
        } catch {
          status = "failed";
        }
        await tx.delivery.update({ where: { id: log.id }, data: { status } });
        await tx.member.update({
          where: { id: memberId },
          data: {
            subscribed: false,
            subscriptionConsumedAt: clock.now(),
          },
        });
      });
    }
    await db.reminderRound.update({
      where: { id: round.id },
      data: { status: "closed" },
    });
  }
}
