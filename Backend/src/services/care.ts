import type { CareRecord, Family, Timer } from "@prisma/client";
import { z } from "zod";
import * as C from "../contracts";
import { db, transaction, type Tx } from "./database";
import { access } from "./permission";
import { fail } from "../lib/errors";
import {
  day,
  startOfDay,
  addDays,
  weekday,
  age,
  type Clock,
} from "../lib/clock";
import { randomBytes } from "node:crypto";
export class CareService {
  constructor(public clock: Clock) {}
  async familyView(tx: Tx, f: Family, u: string) {
    const pref = await tx.preference.findUnique({
      where: { familyId_userId: { familyId: f.id, userId: u } },
    });
    return C.FamilyView.parse({
      ...f,
      archived: !!f.archivedAt,
      age: age(f.birthDate, day(this.clock.now())),
      mode: pref?.mode ?? "formula_only",
    });
  }
  async families(u: string) {
    const user = await db.user.findUniqueOrThrow({ where: { id: u } });
    const fs = await db.family.findMany({
      where: {
        members: { some: { userId: u, status: "active" } },
        OR: [{ archivedAt: null }, { ownerId: u }],
      },
      orderBy: { createdAt: "asc" },
    });
    return {
      canCreate: !user.createdFamilyId,
      families: await Promise.all(fs.map((f) => this.familyView(db, f, u))),
    };
  }
  validateBirth(b: string) {
    if (b > day(this.clock.now()))
      fail(400, "FAM_BIRTH", "出生日期不能晚于今天", {
        birthDate: ["出生日期不能晚于今天"],
      });
  }
  async createFamily(u: string, b: z.infer<typeof C.CreateFamily>) {
    this.validateBirth(b.birthDate);
    return transaction(`user:${u}`, async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: u } });
      if (user.createdFamilyId) {
        const previous = await tx.family.findUniqueOrThrow({
          where: { id: user.createdFamilyId },
        });
        if (previous.creationIntent === b.intentId) {
          await access(tx, u, previous.id);
          return this.familyView(tx, previous, u);
        }
        fail(
          409,
          "FAM_QUOTA",
          "累计只能创建一个家庭，仍可通过邀请加入其他家庭",
        );
      }
      const { intentId, ...fields } = b;
      const f = await tx.family.create({
        data: {
          ...fields,
          creatorId: u,
          ownerId: u,
          creationIntent: intentId,
          members: { create: { userId: u } },
          items: {
            create: [
              { name: "维生素AD滴剂", category: "supplement", preset: true },
              { name: "洗澡", category: "care", preset: true },
              { name: "排气操", category: "care", preset: true },
              { name: "外出", category: "care", preset: true },
            ],
          },
        },
      });
      await tx.user.update({
        where: { id: u },
        data: { createdFamilyId: f.id },
      });
      return this.familyView(tx, f, u);
    });
  }
  async family(u: string, f: string) {
    const a = await access(db, u, f);
    return this.familyView(db, a.family, u);
  }
  async updateFamily(u: string, f: string, b: z.infer<typeof C.FamilyInput>) {
    this.validateBirth(b.birthDate);
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      return this.familyView(
        tx,
        await tx.family.update({ where: { id: f }, data: b }),
        u,
      );
    });
  }
  async members(u: string, f: string) {
    const { family } = await access(db, u, f);
    return (
      await db.member.findMany({
        where: { familyId: f, status: "active" },
        include: { user: true },
        orderBy: { joinedAt: "asc" },
      })
    ).map((m) => ({
      id: m.id,
      userId: m.userId,
      nickname: m.user.nickname,
      relationTag: m.relationTag,
      owner: family.ownerId === m.userId,
      subscribed: m.subscribed,
    }));
  }
  async memberAction(
    u: string,
    f: string,
    id: string,
    action: "tag" | "remove",
    tag = "",
  ) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      const m = await tx.member.findFirst({
        where: { id, familyId: f, status: "active" },
      });
      if (!m) fail(404, "FAM_MEMBER", "成员不存在");
      if (family.ownerId !== u && (action === "remove" || m.userId !== u))
        fail(403, "FAM_OWNER", "无权修改此成员");
      if (action === "remove" && m.userId === family.ownerId)
        fail(409, "FAM_TRANSFER", "请先转让所有权");
      await tx.member.update({
        where: { id },
        data: action === "tag" ? { relationTag: tag } : { status: "removed" },
      });
      return { ok: true };
    });
  }
  async leave(u: string, f: string) {
    return transaction(f, async (tx) => {
      const { family, member } = await access(tx, u, f, true);
      if (family.ownerId === u)
        fail(409, "FAM_TRANSFER", "请先转让所有权；仅剩本人时可归档");
      await tx.member.update({
        where: { id: member.id },
        data: { status: "left" },
      });
      return { ok: true };
    });
  }
  async transfer(u: string, f: string, target: string) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      const m = await tx.member.findUnique({
        where: { familyId_userId: { familyId: f, userId: target } },
      });
      if (!m || m.status !== "active" || target === u)
        fail(400, "FAM_MEMBER", "请选择其他有效成员");
      await tx.family.update({ where: { id: f }, data: { ownerId: target } });
      await tx.ownershipChange.create({
        data: {
          familyId: f,
          fromUserId: u,
          toUserId: target,
          at: this.clock.now(),
        },
      });
      return { ok: true };
    });
  }
  async archive(u: string, f: string) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      if (
        (await tx.member.count({
          where: { familyId: f, status: "active" },
        })) !== 1
      )
        fail(409, "FAM_MEMBERS", "仅剩所有者时才能归档");
      if (await tx.timer.count({ where: { familyId: f, status: "active" } }))
        fail(409, "TIMER_ACTIVE", "请先结束或取消进行中的计时");
      await tx.family.update({
        where: { id: f },
        data: { archivedAt: this.clock.now() },
      });
      return { ok: true };
    });
  }
  inviteView(i: {
    id: string;
    code: string;
    expiresAt: Date;
    status: string;
    family: { name: string };
  }) {
    return {
      id: i.id,
      code: i.code,
      expiresAt: i.expiresAt.toISOString(),
      status: i.status,
      familyName: i.family.name,
    };
  }
  async invites(u: string, f: string) {
    await access(db, u, f, false, true);
    return (
      await db.invite.findMany({
        where: { familyId: f },
        include: { family: true },
        orderBy: { expiresAt: "desc" },
      })
    ).map((i) => this.inviteView(i));
  }
  async createInvite(u: string, f: string) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      const i = await tx.invite.create({
        data: {
          familyId: f,
          code: randomBytes(20).toString("hex"),
          expiresAt: new Date(this.clock.now().getTime() + 86400000),
          createdBy: u,
        },
        include: { family: true },
      });
      return this.inviteView(i);
    });
  }
  async revokeInvite(u: string, f: string, id: string) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      const n = await tx.invite.updateMany({
        where: { id, familyId: f, status: "pending" },
        data: { status: "revoked" },
      });
      if (!n.count) fail(409, "FAM_INVITE", "邀请已失效");
      return { ok: true };
    });
  }
  async validInvite(tx: Tx, code: string) {
    const i = await tx.invite.findUnique({
      where: { code },
      include: { family: true },
    });
    if (
      !i ||
      i.status !== "pending" ||
      i.expiresAt <= this.clock.now() ||
      i.family.archivedAt
    )
      fail(409, "FAM_INVITE", "邀请已过期、撤销或使用");
    return i;
  }
  async invite(code: string) {
    return this.inviteView(await this.validInvite(db, code));
  }
  async join(u: string, code: string) {
    const existing = await db.invite.findUnique({ where: { code } });
    if (!existing) fail(409, "FAM_INVITE", "邀请无效");
    return transaction(existing.familyId, async (tx) => {
      const i = await this.validInvite(tx, code);
      const prior = await tx.member.findUnique({
        where: { familyId_userId: { familyId: i.familyId, userId: u } },
      });
      if (prior?.status === "active") return this.familyView(tx, i.family, u);
      await tx.invite.update({
        where: { id: i.id },
        data: { status: "used", usedBy: u },
      });
      await tx.member.upsert({
        where: { familyId_userId: { familyId: i.familyId, userId: u } },
        create: { familyId: i.familyId, userId: u },
        update: {
          status: "active",
          subscribed: false,
          joinedAt: this.clock.now(),
        },
      });
      return this.familyView(tx, i.family, u);
    });
  }
  async identity(tx: Tx, f: string, u: string) {
    const m = await tx.member.findUnique({
      where: { familyId_userId: { familyId: f, userId: u } },
      include: { user: true },
    });
    return m
      ? m.user.nickname +
          (m.relationTag && m.relationTag !== m.user.nickname
            ? `（${m.relationTag}）`
            : "")
      : "原照护成员";
  }
  async recordView(tx: Tx, r: CareRecord, u: string, f: Family) {
    const item = r.itemId
      ? await tx.careItem.findUnique({ where: { id: r.itemId } })
      : null;
    const names: Record<string, string> = {
      formula_feed: "瓶喂",
      breast_feed: "亲喂",
      supplement: "补剂",
      temperature: "体温",
      stool: "大便",
      diaper_rash: "红屁屁",
      care: "护理",
      sleep: "睡眠",
    };
    let suffix =
      r.type === "formula_feed"
        ? `${r.amountMl} 毫升`
        : r.type === "temperature"
          ? `${r.temperatureC} ℃`
          : r.type === "stool"
            ? r.stoolAmount
            : r.type === "diaper_rash"
              ? r.rashState
              : (item?.name ?? "");
    if (r.startAt && r.endAt)
      suffix = `${Math.round((r.endAt.getTime() - r.startAt.getTime()) / 60000)} 分钟`;
    return C.RecordView.parse({
      ...r,
      occurredAt: r.occurredAt.toISOString(),
      startAt: r.startAt?.toISOString() ?? null,
      endAt: r.endAt?.toISOString() ?? null,
      itemName: item?.name ?? "",
      creator: await this.identity(tx, r.familyId, r.createdBy),
      modifier: await this.identity(tx, r.familyId, r.lastModifiedBy),
      canEdit: !f.archivedAt && (u === f.ownerId || u === r.createdBy),
      summary: `${names[r.type]} ${suffix ?? ""}`,
    });
  }
  recordData(b: C.RecordBody) {
    return {
      type: b.type,
      occurredAt: new Date(
        b.startAt && ["breast_feed", "sleep"].includes(b.type)
          ? b.startAt
          : b.occurredAt,
      ),
      startAt: ["breast_feed", "sleep"].includes(b.type)
        ? new Date(b.startAt!)
        : null,
      endAt: ["breast_feed", "sleep"].includes(b.type)
        ? new Date(b.endAt!)
        : null,
      amountMl: b.type === "formula_feed" ? b.amountMl! : null,
      temperatureC: b.type === "temperature" ? b.temperatureC! : null,
      stoolAmount: b.type === "stool" ? b.stoolAmount! : null,
      rashState: ["stool", "diaper_rash"].includes(b.type)
        ? (b.rashState ?? "未标记")
        : null,
      itemId: ["supplement", "care"].includes(b.type) ? b.itemId! : null,
      note: b.note,
    };
  }
  async validateRecord(tx: Tx, f: string, b: C.RecordBody) {
    if (
      new Date(b.occurredAt) > this.clock.now() ||
      (b.endAt && new Date(b.endAt) > this.clock.now())
    )
      fail(400, "REC_TIME", "记录时间不能晚于当前时间", {
        occurredAt: ["记录时间不能晚于当前时间"],
      });
    if (["supplement", "care"].includes(b.type)) {
      const i = await tx.careItem.findFirst({
        where: { id: b.itemId, familyId: f, category: b.type },
      });
      if (!i) fail(400, "REC_ITEM", "请选择当前家庭的有效项目");
    }
  }
  async records(u: string, f: string, q: z.infer<typeof C.RecordsQuery>) {
    const { family } = await access(db, u, f);
    if (
      q.cursor &&
      !(await db.careRecord.findFirst({ where: { id: q.cursor, familyId: f } }))
    )
      fail(400, "REC_CURSOR", "分页位置无效");
    const list = await db.careRecord.findMany({
      where: {
        familyId: f,
        deletedAt: null,
        ...(q.type ? { type: q.type } : {}),
        ...(q.date
          ? {
              occurredAt: {
                gte: startOfDay(q.date),
                lt: startOfDay(addDays(q.date, 1)),
              },
            }
          : {}),
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const hasMore = list.length > q.limit;
    const rows = list.slice(0, q.limit);
    return {
      records: await Promise.all(
        rows.map((r) => this.recordView(db, r, u, family)),
      ),
      nextCursor: hasMore ? rows.at(-1)!.id : null,
    };
  }
  async record(u: string, f: string, id: string) {
    const { family } = await access(db, u, f);
    const r = await db.careRecord.findFirst({
      where: { id, familyId: f, deletedAt: null },
    });
    if (!r) fail(404, "REC_NOT_FOUND", "记录不存在");
    return this.recordView(db, r, u, family);
  }
  async saveRecord(u: string, f: string, b: C.RecordBody, id?: string) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      await this.validateRecord(tx, f, b);
      if (id) {
        const old = await tx.careRecord.findFirst({
          where: { id, familyId: f, deletedAt: null },
        });
        if (!old) fail(404, "REC_NOT_FOUND", "记录不存在");
        if (old.createdBy !== u && family.ownerId !== u)
          fail(403, "REC_PERMISSION", "只能修改自己创建的记录");
        if (b.version !== old.version)
          fail(409, "REC_VERSION", "记录已更新，请重新打开");
        return this.recordView(
          tx,
          await tx.careRecord.update({
            where: { id },
            data: {
              ...this.recordData(b),
              lastModifiedBy: u,
              version: { increment: 1 },
            },
          }),
          u,
          family,
        );
      }
      const previous = await tx.careRecord.findUnique({
        where: {
          familyId_createdBy_intentId: {
            familyId: f,
            createdBy: u,
            intentId: b.intentId,
          },
        },
      });
      if (previous) {
        const expected = this.recordData(b);
        const actual = Object.fromEntries(
          Object.keys(expected).map((k) => [
            k,
            previous[k as keyof CareRecord],
          ]),
        );
        if (JSON.stringify(actual) !== JSON.stringify(expected))
          fail(409, "REC_INTENT_CHANGED", "这次提交已保存，请查看原记录后编辑");
        return this.recordView(tx, previous, u, family);
      }
      return this.recordView(
        tx,
        await tx.careRecord.create({
          data: {
            ...this.recordData(b),
            familyId: f,
            createdBy: u,
            lastModifiedBy: u,
            intentId: b.intentId,
          },
        }),
        u,
        family,
      );
    });
  }
  async deleteRecord(u: string, f: string, id: string) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      const r = await tx.careRecord.findFirst({ where: { id, familyId: f } });
      if (!r) fail(404, "REC_NOT_FOUND", "记录不存在");
      if (r.createdBy !== u && family.ownerId !== u)
        fail(403, "REC_PERMISSION", "只能删除自己创建的记录");
      await tx.careRecord.update({
        where: { id },
        data: {
          deletedAt: this.clock.now(),
          lastModifiedBy: u,
          version: { increment: 1 },
        },
      });
      return { ok: true };
    });
  }
  async timerView(tx: Tx, t: Timer, u: string, f: Family) {
    return C.TimerView.parse({
      ...t,
      startedAt: t.startedAt.toISOString(),
      initiator: await this.identity(tx, t.familyId, t.startedBy),
      currentOperator: await this.identity(tx, t.familyId, u),
      canCancel: !f.archivedAt && (u === t.startedBy || u === f.ownerId),
      elapsedSeconds: Math.max(
        0,
        Math.floor((this.clock.now().getTime() - t.startedAt.getTime()) / 1000),
      ),
    });
  }
  async timers(u: string, f: string) {
    const { family } = await access(db, u, f);
    return Promise.all(
      (
        await db.timer.findMany({ where: { familyId: f, status: "active" } })
      ).map((t) => this.timerView(db, t, u, family)),
    );
  }
  async startTimer(u: string, f: string, type: z.infer<typeof C.TimerType>) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      if (
        await tx.timer.findFirst({
          where: { familyId: f, type, status: "active" },
        })
      )
        fail(409, "TIMER_ALREADY_ACTIVE", "已有进行中的计时");
      return this.timerView(
        tx,
        await tx.timer.create({
          data: {
            familyId: f,
            type,
            startedBy: u,
            startedAt: this.clock.now(),
          },
        }),
        u,
        family,
      );
    });
  }
  async finishTimer(
    u: string,
    f: string,
    id: string,
    version: number,
    cancel = false,
  ) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      const t = await tx.timer.findFirst({ where: { id, familyId: f } });
      if (!t) fail(404, "TIMER_NOT_FOUND", "计时不存在");
      if (cancel && u !== t.startedBy && u !== family.ownerId)
        fail(403, "TIMER_PERMISSION", "仅发起者或当前所有者可取消");
      if (t.status === "finished" && !cancel && t.recordId)
        return this.recordView(
          tx,
          await tx.careRecord.findUniqueOrThrow({ where: { id: t.recordId } }),
          u,
          family,
        );
      if (t.status === "cancelled" && cancel) return { ok: true };
      if (t.status !== "active" || t.version !== version)
        fail(409, "TIMER_CHANGED", "计时状态已变化，请刷新");
      if (this.clock.now() < t.startedAt)
        fail(400, "TIMER_TIME", "结束时间不得早于开始时间");
      if (cancel) {
        await tx.timer.update({
          where: { id },
          data: { status: "cancelled", version: { increment: 1 } },
        });
        return { ok: true };
      }
      const r = await tx.careRecord.create({
        data: {
          familyId: f,
          type: t.type,
          occurredAt: t.startedAt,
          startAt: t.startedAt,
          endAt: this.clock.now(),
          createdBy: t.startedBy,
          lastModifiedBy: u,
          intentId: t.id,
          timerId: t.id,
        },
      });
      await tx.timer.update({
        where: { id },
        data: { status: "finished", recordId: r.id, version: { increment: 1 } },
      });
      return this.recordView(tx, r, u, family);
    });
  }
  async items(u: string, f: string) {
    await access(db, u, f);
    return db.careItem.findMany({
      where: { familyId: f },
      orderBy: [{ category: "desc" }, { name: "asc" }],
    });
  }
  async createItem(u: string, f: string, b: z.infer<typeof C.ItemInput>) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      return tx.careItem.upsert({
        where: { familyId_category_name: { familyId: f, ...b } },
        create: { familyId: f, ...b },
        update: {},
      });
    });
  }
  async plans(u: string, f: string) {
    await access(db, u, f);
    return (
      await db.reminderPlan.findMany({
        where: { item: { familyId: f } },
        include: { item: true },
      })
    ).map((p) => ({ ...p, name: p.item.name, category: p.item.category }));
  }
  async savePlan(
    u: string,
    f: string,
    id: string,
    b: z.infer<typeof C.PlanInput>,
  ) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      const item = await tx.careItem.findFirst({ where: { id, familyId: f } });
      if (!item) fail(404, "REM_ITEM", "项目不存在");
      const receivers = [...new Set(b.receivers)];
      if (
        (await tx.member.count({
          where: { id: { in: receivers }, familyId: f, status: "active" },
        })) !== receivers.length
      )
        fail(400, "REM_RECEIVERS", "请选择有效接收成员");
      const p = await tx.reminderPlan.upsert({
        where: { itemId: id },
        create: { itemId: id, ...b, receivers },
        update: { ...b, receivers },
      });
      return { ...p, name: item.name, category: item.category };
    });
  }
  async completion(tx: Tx, itemId: string, date: string) {
    const record = await tx.careRecord.findFirst({
      where: {
        itemId,
        deletedAt: null,
        occurredAt: { gte: startOfDay(date), lt: startOfDay(addDays(date, 1)) },
      },
    });
    const manual = await tx.manualCheck.findUnique({
      where: { itemId_date: { itemId, date } },
    });
    return {
      state: record
        ? ("recorded" as const)
        : manual
          ? ("manual" as const)
          : ("pending" as const),
      manual: !!manual,
      recordId: record?.id ?? null,
    };
  }
  async todos(u: string, f: string) {
    await access(db, u, f);
    const date = day(this.clock.now());
    const ps = await db.reminderPlan.findMany({
      where: {
        enabled: true,
        weekdays: { has: weekday(date) },
        item: { familyId: f },
      },
      include: { item: true },
      orderBy: { time: "asc" },
    });
    return Promise.all(
      ps.map(async (p) => ({
        itemId: p.itemId,
        name: p.item.name,
        category: p.item.category,
        time: p.time,
        date,
        ...(await this.completion(db, p.itemId, date)),
      })),
    );
  }
  async check(
    u: string,
    f: string,
    id: string,
    b: z.infer<typeof C.CheckInput>,
  ) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true);
      if (b.date !== day(this.clock.now()))
        fail(400, "REM_TODAY", "只能操作北京时间当天的待办");
      if (!(await tx.careItem.findFirst({ where: { id, familyId: f } })))
        fail(404, "REM_ITEM", "项目不存在");
      if (b.completed)
        await tx.manualCheck.upsert({
          where: { itemId_date: { itemId: id, date: b.date } },
          create: { itemId: id, date: b.date, checkedBy: u },
          update: {},
        });
      else
        await tx.manualCheck.deleteMany({
          where: { itemId: id, date: b.date },
        });
      return { ok: true };
    });
  }
  async subscribe(u: string, f: string, subscribed: boolean) {
    return transaction(f, async (tx) => {
      const { member } = await access(tx, u, f, true);
      await tx.member.update({
        where: { id: member.id },
        data: {
          subscribed,
          subscriptionGrantedAt: subscribed ? this.clock.now() : undefined,
          subscriptionConsumedAt: subscribed ? null : this.clock.now(),
        },
      });
      return { ok: true };
    });
  }
  async preference(u: string, f: string, mode: z.infer<typeof C.Mode>) {
    return transaction(f, async (tx) => {
      await access(tx, u, f, true);
      await tx.preference.upsert({
        where: { familyId_userId: { familyId: f, userId: u } },
        create: { familyId: f, userId: u, mode },
        update: { mode },
      });
      return { mode };
    });
  }
  async stats(u: string, f: string, q: z.infer<typeof C.StatsQuery>) {
    const family = await this.family(u, f);
    const start =
      q.period === "week" ? addDays(q.date, 1 - weekday(q.date)) : q.date;
    const end = addDays(start, q.period === "week" ? 6 : 0);
    const days = Array.from(
      { length: q.period === "week" ? 7 : 1 },
      (_, i) => ({
        date: addDays(start, i),
        formulaMl: 0,
        formulaCount: 0,
        breastCount: 0,
        breastMinutes: 0,
      }),
    );
    const rs = await db.careRecord.findMany({
      where: {
        familyId: f,
        deletedAt: null,
        OR: [
          {
            type: "formula_feed",
            occurredAt: {
              gte: startOfDay(start),
              lt: startOfDay(addDays(end, 1)),
            },
          },
          {
            type: "breast_feed",
            startAt: { lt: startOfDay(addDays(end, 1)) },
            endAt: { gte: startOfDay(start) },
          },
        ],
      },
    });
    for (const r of rs)
      for (const d of days) {
        if (r.type === "formula_feed" && day(r.occurredAt) === d.date) {
          d.formulaMl += r.amountMl ?? 0;
          d.formulaCount++;
        }
        if (r.type === "breast_feed" && r.startAt && r.endAt) {
          if (day(r.startAt) === d.date) d.breastCount++;
          d.breastMinutes +=
            Math.max(
              0,
              Math.min(
                r.endAt.getTime(),
                startOfDay(addDays(d.date, 1)).getTime(),
              ) - Math.max(r.startAt.getTime(), startOfDay(d.date).getTime()),
            ) / 60000;
        }
      }
    const total = days.reduce(
      (a, d) => ({
        date: start,
        formulaMl: a.formulaMl + d.formulaMl,
        formulaCount: a.formulaCount + d.formulaCount,
        breastCount: a.breastCount + d.breastCount,
        breastMinutes: a.breastMinutes + d.breastMinutes,
      }),
      {
        date: start,
        formulaMl: 0,
        formulaCount: 0,
        breastCount: 0,
        breastMinutes: 0,
      },
    );
    return { start, end, mode: family.mode, days, total };
  }
  async home(u: string, f: string) {
    return {
      family: await this.family(u, f),
      timers: await this.timers(u, f),
      todos: await this.todos(u, f),
      recent: (await this.records(u, f, { limit: 5 })).records,
      today: day(this.clock.now()),
    };
  }
}
