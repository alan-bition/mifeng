import type {
  Baby as BabyRow,
  CareRecord,
  Family,
  Timer,
} from "@prisma/client";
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
  localTime,
  monthEnd,
  type Clock,
} from "../lib/clock";
import { randomBytes } from "node:crypto";
import { aggregateStool } from "../lib/stool-stats";
export class CareService {
  constructor(public clock: Clock) {}
  babyView(b: BabyRow) {
    return C.BabyView.parse({
      ...b,
      archived: !!b.archivedAt,
      age: age(b.birthDate, day(this.clock.now())),
    });
  }
  async selectedBaby(tx: Tx, f: Family, babyId?: string, write = false) {
    let baby = babyId
      ? await tx.baby.findFirst({ where: { id: babyId, familyId: f.id } })
      : null;
    if (!baby && babyId) fail(404, "BABY_NOT_FOUND", "宝宝不存在");
    if (!baby && f.defaultBabyId)
      baby = await tx.baby.findFirst({
        where: { id: f.defaultBabyId, familyId: f.id },
      });
    if (!baby)
      baby = await tx.baby.findFirst({
        where: { familyId: f.id, archivedAt: null },
        orderBy: { createdAt: "asc" },
      });
    if (!baby)
      baby = await tx.baby.findFirst({
        where: { familyId: f.id },
        orderBy: { createdAt: "asc" },
      });
    if (!baby) fail(500, "BABY_MISSING", "家庭没有可用的宝宝档案");
    if (write && baby.archivedAt)
      fail(403, "BABY_ARCHIVED", "已归档宝宝仅可查看历史");
    return baby;
  }
  async syncLegacyFamily(tx: Tx, f: Family, baby: BabyRow) {
    return tx.family.update({
      where: { id: f.id },
      data: {
        defaultBabyId: baby.id,
        babyName: baby.name,
        birthDate: baby.birthDate,
        defaultFormulaMl: baby.defaultFormulaMl,
      },
    });
  }
  async familyView(tx: Tx, f: Family, u: string) {
    const pref = await tx.preference.findUnique({
      where: { familyId_userId: { familyId: f.id, userId: u } },
    });
    const babies = await tx.baby.findMany({
      where: { familyId: f.id },
      orderBy: { createdAt: "asc" },
    });
    const defaultBaby =
      babies.find((b) => b.id === f.defaultBabyId) ??
      babies.find((b) => !b.archivedAt) ??
      babies[0];
    if (!defaultBaby) fail(500, "BABY_MISSING", "家庭没有可用的宝宝档案");
    return C.FamilyView.parse({
      ...f,
      babyName: defaultBaby.name,
      birthDate: defaultBaby.birthDate,
      defaultFormulaMl: defaultBaby.defaultFormulaMl,
      archived: !!f.archivedAt,
      age: age(defaultBaby.birthDate, day(this.clock.now())),
      mode: pref?.mode ?? "formula_only",
      babies: babies.map((b) => this.babyView(b)),
      defaultBabyId: defaultBaby.id,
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
      capabilities: {
        recordDateRange: true,
        reminderDelete: true,
        recordSubmissionLookup: true,
        monthlyStats: true,
        stoolStats: true,
      },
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
      let f = await tx.family.create({
        data: {
          ...fields,
          creatorId: u,
          ownerId: u,
          creationIntent: intentId,
          members: { create: { userId: u } },
        },
      });
      const baby = await tx.baby.create({
        data: {
          familyId: f.id,
          name: b.babyName,
          birthDate: b.birthDate,
          defaultFormulaMl: b.defaultFormulaMl,
          creationIntent: `${intentId}:baby`,
        },
      });
      f = await this.syncLegacyFamily(tx, f, baby);
      await tx.careItem.createMany({
        data: [
          {
            familyId: f.id,
            babyId: baby.id,
            name: "维生素AD滴剂",
            category: "supplement",
            preset: true,
          },
          {
            familyId: f.id,
            babyId: baby.id,
            name: "洗澡",
            category: "care",
            preset: true,
          },
          {
            familyId: f.id,
            babyId: baby.id,
            name: "排气操",
            category: "care",
            preset: true,
          },
          {
            familyId: f.id,
            babyId: baby.id,
            name: "外出",
            category: "care",
            preset: true,
          },
        ],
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
      const family = await tx.family.findUniqueOrThrow({ where: { id: f } });
      const baby = await this.selectedBaby(tx, family, undefined, true);
      const updatedBaby = await tx.baby.update({
        where: { id: baby.id },
        data: {
          name: b.babyName,
          birthDate: b.birthDate,
          defaultFormulaMl: b.defaultFormulaMl,
        },
      });
      const updatedFamily = await tx.family.update({
        where: { id: f },
        data: { name: b.name },
      });
      await this.syncLegacyFamily(tx, updatedFamily, updatedBaby);
      return this.familyView(tx, updatedFamily, u);
    });
  }
  async babies(u: string, f: string) {
    await access(db, u, f);
    return (
      await db.baby.findMany({
        where: { familyId: f },
        orderBy: { createdAt: "asc" },
      })
    ).map((b) => this.babyView(b));
  }
  async createBaby(u: string, f: string, b: z.infer<typeof C.CreateBaby>) {
    this.validateBirth(b.birthDate);
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      const family = await tx.family.findUniqueOrThrow({ where: { id: f } });
      const prior = await tx.baby.findUnique({
        where: { creationIntent: b.intentId },
      });
      if (prior) return this.babyView(prior);
      const baby = await tx.baby.create({
        data: {
          familyId: f,
          name: b.name,
          birthDate: b.birthDate,
          defaultFormulaMl: b.defaultFormulaMl,
          creationIntent: b.intentId,
        },
      });
      await tx.careItem.createMany({
        data: [
          {
            familyId: f,
            babyId: baby.id,
            name: "维生素AD滴剂",
            category: "supplement",
            preset: true,
          },
          {
            familyId: f,
            babyId: baby.id,
            name: "洗澡",
            category: "care",
            preset: true,
          },
          {
            familyId: f,
            babyId: baby.id,
            name: "排气操",
            category: "care",
            preset: true,
          },
          {
            familyId: f,
            babyId: baby.id,
            name: "外出",
            category: "care",
            preset: true,
          },
        ],
      });
      if (!family.defaultBabyId) await this.syncLegacyFamily(tx, family, baby);
      return this.babyView(baby);
    });
  }
  async updateBaby(
    u: string,
    f: string,
    id: string,
    b: z.infer<typeof C.UpdateBaby>,
  ) {
    this.validateBirth(b.birthDate);
    return transaction(f, async (tx) => {
      await access(tx, u, f, true, true);
      const family = await tx.family.findUniqueOrThrow({ where: { id: f } });
      const baby = await tx.baby.findFirst({ where: { id, familyId: f } });
      if (!baby) fail(404, "BABY_NOT_FOUND", "宝宝不存在");
      if (b.archived && !baby.archivedAt) {
        const active = await tx.baby.count({
          where: { familyId: f, archivedAt: null },
        });
        if (active <= 1) fail(409, "BABY_LAST_ACTIVE", "至少保留一个活动宝宝");
        if (
          await tx.timer.count({
            where: { familyId: f, babyId: id, status: "active" },
          })
        )
          fail(409, "TIMER_ACTIVE", "请先结束或取消进行中的计时");
      }
      const updated = await tx.baby.update({
        where: { id },
        data: {
          name: b.name,
          birthDate: b.birthDate,
          defaultFormulaMl: b.defaultFormulaMl,
          archivedAt: b.archived ? (baby.archivedAt ?? this.clock.now()) : null,
        },
      });
      if (family.defaultBabyId === id && b.archived) {
        const next = await tx.baby.findFirst({
          where: { familyId: f, archivedAt: null },
          orderBy: { createdAt: "asc" },
        });
        if (!next) fail(409, "BABY_LAST_ACTIVE", "至少保留一个活动宝宝");
        await this.syncLegacyFamily(tx, family, next);
      } else if (family.defaultBabyId === id) {
        await this.syncLegacyFamily(tx, family, updated);
      }
      return this.babyView(updated);
    });
  }
  async archiveBaby(u: string, f: string, id: string) {
    const baby = await this.babies(u, f);
    const current = baby.find((b) => b.id === id);
    if (!current) fail(404, "BABY_NOT_FOUND", "宝宝不存在");
    return this.updateBaby(u, f, id, {
      name: current.name,
      birthDate: current.birthDate,
      defaultFormulaMl: current.defaultFormulaMl,
      archived: true,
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
  recordViewWithMeta(
    r: CareRecord,
    u: string,
    f: Family,
    itemName: string,
    creator: string,
    modifier: string,
  ) {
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
              : itemName;
    if (r.startAt && r.endAt)
      suffix = `${Math.round((r.endAt.getTime() - r.startAt.getTime()) / 60000)} 分钟`;
    return C.RecordView.parse({
      ...r,
      occurredAt: r.occurredAt.toISOString(),
      startAt: r.startAt?.toISOString() ?? null,
      endAt: r.endAt?.toISOString() ?? null,
      itemName,
      creator,
      modifier,
      canEdit: !f.archivedAt && (u === f.ownerId || u === r.createdBy),
      summary: `${names[r.type]} ${suffix ?? ""}`,
    });
  }
  async recordView(tx: Tx, r: CareRecord, u: string, f: Family) {
    const item = r.itemId
      ? await tx.careItem.findUnique({ where: { id: r.itemId } })
      : null;
    return this.recordViewWithMeta(
      r,
      u,
      f,
      item?.name ?? "",
      await this.identity(tx, r.familyId, r.createdBy),
      await this.identity(tx, r.familyId, r.lastModifiedBy),
    );
  }
  async recordViews(tx: Tx, rows: CareRecord[], u: string, f: Family) {
    const itemIds = [
      ...new Set(rows.flatMap((r) => (r.itemId ? [r.itemId] : []))),
    ];
    const userIds = [
      ...new Set(rows.flatMap((r) => [r.createdBy, r.lastModifiedBy])),
    ];
    const [items, members] = await Promise.all([
      itemIds.length
        ? tx.careItem.findMany({
            where: { familyId: f.id, id: { in: itemIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      tx.member.findMany({
        where: { familyId: f.id, userId: { in: userIds } },
        select: {
          userId: true,
          relationTag: true,
          user: { select: { nickname: true } },
        },
      }),
    ]);
    const itemNames = new Map(items.map((item) => [item.id, item.name]));
    const identities = new Map(
      members.map((member) => [
        member.userId,
        member.user.nickname +
          (member.relationTag && member.relationTag !== member.user.nickname
            ? `（${member.relationTag}）`
            : ""),
      ]),
    );
    return rows.map((r) =>
      this.recordViewWithMeta(
        r,
        u,
        f,
        r.itemId ? (itemNames.get(r.itemId) ?? "") : "",
        identities.get(r.createdBy) ?? "原照护成员",
        identities.get(r.lastModifiedBy) ?? "原照护成员",
      ),
    );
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
  async validateRecord(tx: Tx, f: string, babyId: string, b: C.RecordBody) {
    if (
      new Date(b.occurredAt) > this.clock.now() ||
      (b.endAt && new Date(b.endAt) > this.clock.now())
    )
      fail(400, "REC_TIME", "记录时间不能晚于当前时间", {
        occurredAt: ["记录时间不能晚于当前时间"],
      });
    if (["supplement", "care"].includes(b.type)) {
      const i = await tx.careItem.findFirst({
        where: { id: b.itemId, familyId: f, babyId, category: b.type },
      });
      if (!i) fail(400, "REC_ITEM", "请选择当前家庭的有效项目");
    }
  }
  async records(u: string, f: string, q: z.infer<typeof C.RecordsQuery>) {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, q.babyId);
    if (!!q.startDate !== !!q.endDate || (q.date && q.startDate))
      fail(400, "REC_RANGE", "日期范围需完整填写，且不能与单日同时使用");
    if (
      q.startDate &&
      q.endDate &&
      (q.startDate > q.endDate ||
        startOfDay(q.endDate).getTime() - startOfDay(q.startDate).getTime() >
          30 * 86400000)
    )
      fail(400, "REC_RANGE", "请选择不超过31天的日期范围");
    if (
      q.cursor &&
      !(await db.careRecord.findFirst({
        where: { id: q.cursor, familyId: f, babyId: baby.id },
      }))
    )
      fail(400, "REC_CURSOR", "分页位置无效");
    const list = await db.careRecord.findMany({
      where: {
        familyId: f,
        babyId: baby.id,
        deletedAt: null,
        ...(q.type ? { type: q.type } : {}),
        ...(q.date || q.startDate
          ? {
              occurredAt: {
                gte: startOfDay(q.date ?? q.startDate!),
                lt: startOfDay(addDays(q.date ?? q.endDate!, 1)),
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
      records: await this.recordViews(db, rows, u, family),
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
  async recordSubmission(
    u: string,
    f: string,
    intent: string,
    babyId?: string,
  ): Promise<C.RecordSubmissionDto> {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, babyId);
    const previous = await db.careRecord.findUnique({
      where: {
        familyId_createdBy_intentId: {
          familyId: f,
          createdBy: u,
          intentId: intent,
        },
      },
    });
    if (!previous) return { status: "missing" };
    if (previous.babyId !== baby.id)
      fail(409, "BABY_CHANGED", "这次提交属于其他宝宝，请重新打开记录页面");
    if (previous.deletedAt) return { status: "deleted" };
    return {
      status: "saved",
      record: await this.recordView(db, previous, u, family),
    };
  }
  async saveRecord(u: string, f: string, b: C.RecordBody, id?: string) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      const baby = await this.selectedBaby(tx, family, b.babyId, true);
      await this.validateRecord(tx, f, baby.id, b);
      if (id) {
        const old = await tx.careRecord.findFirst({
          where: { id, familyId: f, deletedAt: null },
        });
        if (!old) fail(404, "REC_NOT_FOUND", "记录不存在");
        if (old.babyId !== baby.id)
          fail(409, "BABY_CHANGED", "记录属于其他宝宝，请重新打开");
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
        if (previous.babyId !== baby.id)
          fail(409, "BABY_CHANGED", "这次提交属于其他宝宝，请重新记录");
        if (previous.deletedAt)
          fail(
            409,
            "REC_INTENT_DELETED",
            "原提交对应的记录已删除，本次未新增记录",
          );
        const expected = this.recordData(b);
        const actual = Object.fromEntries(
          Object.keys(expected).map((k) => [
            k,
            previous[k as keyof CareRecord],
          ]),
        );
        if (JSON.stringify(actual) !== JSON.stringify(expected))
          fail(
            409,
            "REC_INTENT_CHANGED",
            "原提交已保存，本次未新增记录，请查看原记录或明确新增另一笔",
            {
              recordId: [previous.id],
              occurredAt: [previous.occurredAt.toISOString()],
            },
          );
        return this.recordView(tx, previous, u, family);
      }
      return this.recordView(
        tx,
        await tx.careRecord.create({
          data: {
            ...this.recordData(b),
            familyId: f,
            babyId: baby.id,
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
  async timerViews(tx: Tx, rows: Timer[], u: string, f: Family) {
    const userIds = [...new Set([u, ...rows.map((t) => t.startedBy)])];
    const members = await tx.member.findMany({
      where: { familyId: f.id, userId: { in: userIds } },
      select: {
        userId: true,
        relationTag: true,
        user: { select: { nickname: true } },
      },
    });
    const identities = new Map(
      members.map((member) => [
        member.userId,
        member.user.nickname +
          (member.relationTag && member.relationTag !== member.user.nickname
            ? `（${member.relationTag}）`
            : ""),
      ]),
    );
    return rows.map((t) =>
      C.TimerView.parse({
        ...t,
        startedAt: t.startedAt.toISOString(),
        initiator: identities.get(t.startedBy) ?? "原照护成员",
        currentOperator: identities.get(u) ?? "原照护成员",
        canCancel: !f.archivedAt && (u === t.startedBy || u === f.ownerId),
        elapsedSeconds: Math.max(
          0,
          Math.floor(
            (this.clock.now().getTime() - t.startedAt.getTime()) / 1000,
          ),
        ),
      }),
    );
  }
  async timers(u: string, f: string, babyId?: string) {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, babyId);
    const rows = await db.timer.findMany({
      where: { familyId: f, babyId: baby.id, status: "active" },
    });
    return this.timerViews(db, rows, u, family);
  }
  async startTimer(
    u: string,
    f: string,
    type: z.infer<typeof C.TimerType>,
    babyId?: string,
  ) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      const baby = await this.selectedBaby(tx, family, babyId, true);
      if (
        await tx.timer.findFirst({
          where: { familyId: f, babyId: baby.id, type, status: "active" },
        })
      )
        fail(409, "TIMER_ALREADY_ACTIVE", "已有进行中的计时");
      return this.timerView(
        tx,
        await tx.timer.create({
          data: {
            familyId: f,
            babyId: baby.id,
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
          babyId: t.babyId,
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
  async items(u: string, f: string, babyId?: string) {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, babyId);
    return db.careItem.findMany({
      where: { familyId: f, babyId: baby.id },
      orderBy: [{ category: "desc" }, { name: "asc" }],
    });
  }
  async createItem(u: string, f: string, b: z.infer<typeof C.ItemInput>) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true, true);
      const baby = await this.selectedBaby(tx, family, b.babyId, true);
      const { babyId: _ignored, ...fields } = b;
      return tx.careItem.upsert({
        where: {
          familyId_babyId_category_name: {
            familyId: f,
            babyId: baby.id,
            ...fields,
          },
        },
        create: { familyId: f, babyId: baby.id, ...fields },
        update: {},
      });
    });
  }
  async plans(u: string, f: string, babyId?: string) {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, babyId);
    return (
      await db.reminderPlan.findMany({
        where: { item: { familyId: f, babyId: baby.id } },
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
      const { family } = await access(tx, u, f, true, true);
      const item = await tx.careItem.findFirst({ where: { id, familyId: f } });
      if (!item) fail(404, "REM_ITEM", "项目不存在");
      await this.selectedBaby(tx, family, item.babyId, true);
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
  async deletePlan(u: string, f: string, id: string) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true, true);
      const item = await tx.careItem.findFirst({ where: { id, familyId: f } });
      if (!item) fail(404, "REM_ITEM", "项目不存在");
      await this.selectedBaby(tx, family, item.babyId, true);
      await tx.reminderPlan.deleteMany({ where: { itemId: id } });
      return { ok: true as const };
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
  async todos(u: string, f: string, babyId?: string) {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, babyId);
    return this.todosForBaby(f, baby.id);
  }
  async todosForBaby(f: string, babyId: string) {
    const date = day(this.clock.now());
    const ps = await db.reminderPlan.findMany({
      where: {
        enabled: true,
        weekdays: { has: weekday(date) },
        item: { familyId: f, babyId },
      },
      include: { item: true },
      orderBy: { time: "asc" },
    });
    if (!ps.length) return [];
    const ids = ps.map((p) => p.itemId);
    const [records, checks] = await Promise.all([
      db.careRecord.findMany({
        where: {
          itemId: { in: ids },
          deletedAt: null,
          occurredAt: {
            gte: startOfDay(date),
            lt: startOfDay(addDays(date, 1)),
          },
        },
        select: { id: true, itemId: true },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      }),
      db.manualCheck.findMany({
        where: { itemId: { in: ids }, date },
        select: { itemId: true },
      }),
    ]);
    const recorded = new Map<string, string>();
    for (const r of records)
      if (r.itemId && !recorded.has(r.itemId)) recorded.set(r.itemId, r.id);
    const manual = new Set(checks.map((c) => c.itemId));
    return ps.map((p) => ({
      itemId: p.itemId,
      name: p.item.name,
      category: p.item.category,
      time: p.time,
      date,
      state: recorded.has(p.itemId)
        ? ("recorded" as const)
        : manual.has(p.itemId)
          ? ("manual" as const)
          : ("pending" as const),
      manual: manual.has(p.itemId),
      recordId: recorded.get(p.itemId) ?? null,
    }));
  }
  async check(
    u: string,
    f: string,
    id: string,
    b: z.infer<typeof C.CheckInput>,
  ) {
    return transaction(f, async (tx) => {
      const { family } = await access(tx, u, f, true);
      if (b.date !== day(this.clock.now()))
        fail(400, "REM_TODAY", "只能操作北京时间当天的待办");
      const item = await tx.careItem.findFirst({ where: { id, familyId: f } });
      if (!item) fail(404, "REM_ITEM", "项目不存在");
      await this.selectedBaby(tx, family, item.babyId, true);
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
    const { family: rawFamily } = await access(db, u, f);
    const baby = await this.selectedBaby(db, rawFamily, q.babyId);
    const pref = await db.preference.findUnique({
      where: { familyId_userId: { familyId: f, userId: u } },
      select: { mode: true },
    });
    const monthly = q.period === "month";
    const currentDay = day(this.clock.now());
    if (monthly && q.date.slice(0, 7) > currentDay.slice(0, 7))
      fail(400, "STAT_FUTURE_MONTH", "不能查询未来月份的统计");
    const start = monthly
      ? `${q.date.slice(0, 7)}-01`
      : q.period === "week"
        ? addDays(q.date, 1 - weekday(q.date))
        : q.date;
    const end = monthly
      ? monthEnd(start)
      : addDays(start, q.period === "week" ? 6 : 0);
    const asOf = monthly && end > currentDay ? currentDay : end;
    const stoolAsOf = end < currentDay ? end : currentDay;
    const stoolUpper = startOfDay(addDays(stoolAsOf, 1));
    const lower = startOfDay(start);
    const upper = startOfDay(addDays(asOf, 1));
    const days = Array.from(
      { length: monthly ? Number(end.slice(8)) : q.period === "week" ? 7 : 1 },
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
        babyId: baby.id,
        deletedAt: null,
        OR: [
          { type: "stool", occurredAt: { gte: lower, lt: stoolUpper } },
          {
            type: "formula_feed",
            occurredAt: {
              gte: lower,
              lt: upper,
            },
          },
          {
            type: "breast_feed",
            startAt: { lt: upper },
            endAt: { gte: lower },
          },
        ],
      },
      select: {
        id: true,
        type: true,
        occurredAt: true,
        startAt: true,
        endAt: true,
        amountMl: true,
        stoolAmount: true,
      },
    });
    const stool = aggregateStool(days, stoolAsOf, rs);
    const byDate = new Map(days.map((d) => [d.date, d]));
    const lowerTime = lower.getTime();
    const upperTime = upper.getTime();
    const boundaries = days.map((_, i) => lowerTime + i * 86400000);
    for (const r of rs) {
      if (r.type === "formula_feed") {
        const bucket = byDate.get(day(r.occurredAt));
        if (bucket) {
          bucket.formulaMl += r.amountMl ?? 0;
          bucket.formulaCount++;
        }
      } else if (r.type === "breast_feed" && r.startAt && r.endAt) {
        const started = byDate.get(day(r.startAt));
        if (started) started.breastCount++;
        const from = Math.max(lowerTime, r.startAt.getTime());
        const to = Math.min(upperTime, r.endAt.getTime());
        const first = Math.max(0, Math.floor((from - lowerTime) / 86400000));
        const last = Math.min(
          days.length,
          Math.ceil((to - lowerTime) / 86400000),
        );
        for (let i = first; i < last; i++) {
          const boundary = boundaries[i]!;
          days[i]!.breastMinutes +=
            (Math.min(to, boundary + 86400000) - Math.max(from, boundary)) /
            60000;
        }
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
    const formulaRecords =
      q.period === "day"
        ? rs
            .filter((r) => r.type === "formula_feed" && r.amountMl !== null)
            .map((r) => ({
              id: r.id,
              occurredAt: r.occurredAt.toISOString(),
              amountMl: r.amountMl!,
            }))
            .sort(
              (a, b) =>
                a.occurredAt.localeCompare(b.occurredAt) ||
                a.id.localeCompare(b.id),
            )
        : [];
    return {
      start,
      end,
      ...(monthly ? { asOf } : {}),
      mode: pref?.mode ?? "formula_only",
      baby: this.babyView(baby),
      days,
      total,
      formulaRecords,
      stool,
    };
  }
  async insights(u: string, f: string, q: z.infer<typeof C.InsightQuery>) {
    const { family: rawFamily } = await access(db, u, f);
    const baby = await this.selectedBaby(db, rawFamily, q.babyId);
    const start = addDays(q.endDate, 1 - q.window);
    const previousStart = addDays(start, -q.window);
    const previousEnd = addDays(start, -1);
    const rows = await db.careRecord.findMany({
      where: {
        familyId: f,
        babyId: baby.id,
        deletedAt: null,
        OR: [
          {
            type: "formula_feed",
            occurredAt: {
              gte: startOfDay(previousStart),
              lt: startOfDay(addDays(q.endDate, 1)),
            },
          },
          {
            type: "breast_feed",
            startAt: { lt: startOfDay(addDays(q.endDate, 1)) },
            endAt: { gte: startOfDay(previousStart) },
          },
        ],
      },
      select: {
        id: true,
        type: true,
        occurredAt: true,
        startAt: true,
        endAt: true,
        amountMl: true,
      },
      orderBy: { occurredAt: "asc" },
    });
    const aggregate = (from: string, to: string) => {
      const days = Array.from({ length: q.window }, (_, i) => ({
        date: addDays(from, i),
        formulaMl: 0,
        formulaCount: 0,
        breastCount: 0,
        breastMinutes: 0,
      }));
      for (const r of rows)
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
      return days;
    };
    const current = aggregate(start, q.endDate);
    const previous = aggregate(previousStart, previousEnd);
    const currentRows = rows.filter((r) => {
      const at = r.type === "breast_feed" ? r.startAt : r.occurredAt;
      return at ? day(at) >= start && day(at) <= q.endDate : false;
    });
    const currentFormula = currentRows.filter(
      (r) => r.type === "formula_feed" && r.amountMl !== null,
    );
    const currentBreast = currentRows.filter(
      (r) => r.type === "breast_feed" && r.startAt && r.endAt,
    );
    const totals = current.reduce(
      (a, d) => ({
        formulaMl: a.formulaMl + d.formulaMl,
        formulaCount: a.formulaCount + d.formulaCount,
        breastCount: a.breastCount + d.breastCount,
        breastMinutes: a.breastMinutes + d.breastMinutes,
      }),
      { formulaMl: 0, formulaCount: 0, breastCount: 0, breastMinutes: 0 },
    );
    const previousTotals = previous.reduce(
      (a, d) => ({
        formulaMl: a.formulaMl + d.formulaMl,
        formulaCount: a.formulaCount + d.formulaCount,
        breastCount: a.breastCount + d.breastCount,
        breastMinutes: a.breastMinutes + d.breastMinutes,
      }),
      { formulaMl: 0, formulaCount: 0, breastCount: 0, breastMinutes: 0 },
    );
    const events = currentRows
      .map((r) => (r.type === "breast_feed" ? r.startAt : r.occurredAt))
      .filter((v): v is Date => !!v)
      .sort((a, b) => a.getTime() - b.getTime());
    const intervals = events
      .slice(1)
      .map((at, i) => Math.round((at.getTime() - events[i]!.getTime()) / 60000))
      .filter((v) => v > 0);
    const amounts = currentFormula
      .map((r) => r.amountMl!)
      .sort((a, b) => a - b);
    const medianFormulaMl = amounts.length
      ? amounts[Math.floor((amounts.length - 1) / 2)]!
      : null;
    const periodCounts = new Map<string, number>([
      ["凌晨 00:00–06:00", 0],
      ["上午 06:00–12:00", 0],
      ["下午 12:00–18:00", 0],
      ["晚上 18:00–24:00", 0],
    ]);
    for (const r of currentRows) {
      const at = r.type === "breast_feed" ? r.startAt : r.occurredAt;
      if (!at) continue;
      const hour = Number(localTime(at).slice(0, 2));
      const key =
        hour < 6
          ? "凌晨 00:00–06:00"
          : hour < 12
            ? "上午 06:00–12:00"
            : hour < 18
              ? "下午 12:00–18:00"
              : "晚上 18:00–24:00";
      periodCounts.set(key, (periodCounts.get(key) ?? 0) + 1);
    }
    const activeDays = current.filter(
      (d) => d.formulaCount + d.breastCount > 0 || d.breastMinutes > 0,
    ).length;
    const feedingEvents = currentFormula.length + currentBreast.length;
    const percent = (now: number, before: number) =>
      before ? Math.round(((now - before) / before) * 100) : null;
    const summary =
      activeDays < 3 || feedingEvents < 5
        ? null
        : `近${q.window}天记录了${feedingEvents}次喂养，活动${activeDays}天；奶粉总量较上一周期${percent(totals.formulaMl, previousTotals.formulaMl) === null ? "暂无可比数据" : `${Math.abs(percent(totals.formulaMl, previousTotals.formulaMl)!)}%${percent(totals.formulaMl, previousTotals.formulaMl)! >= 0 ? "增加" : "减少"}`}。`;
    return C.InsightResponse.parse({
      baby: this.babyView(baby),
      start,
      end: q.endDate,
      window: q.window,
      activeDays,
      feedingEvents,
      totals: {
        formulaMl: totals.formulaMl,
        formulaCount: totals.formulaCount,
        breastCount: totals.breastCount,
        breastMinutes: Math.round(totals.breastMinutes),
      },
      daily: current,
      rhythm: {
        averageIntervalMinutes: intervals.length
          ? Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length)
          : null,
        medianFormulaMl,
        periods: [...periodCounts.entries()].map(([period, count]) => ({
          period,
          count,
        })),
      },
      comparison: {
        previousFormulaMl: previousTotals.formulaMl,
        previousFormulaCount: previousTotals.formulaCount,
        formulaMlDeltaPercent: percent(
          totals.formulaMl,
          previousTotals.formulaMl,
        ),
        formulaCountDeltaPercent: percent(
          totals.formulaCount,
          previousTotals.formulaCount,
        ),
      },
      summary,
    });
  }
  async home(u: string, f: string, babyId?: string) {
    const { family } = await access(db, u, f);
    const baby = await this.selectedBaby(db, family, babyId);
    const [view, timerRows, todos, recentRows] = await Promise.all([
      this.familyView(db, family, u),
      db.timer.findMany({
        where: { familyId: f, babyId: baby.id, status: "active" },
      }),
      this.todosForBaby(f, baby.id),
      db.careRecord.findMany({
        where: { familyId: f, babyId: baby.id, deletedAt: null },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        take: 5,
      }),
    ]);
    const [timers, recent] = await Promise.all([
      this.timerViews(db, timerRows, u, family),
      this.recordViews(db, recentRows, u, family),
    ]);
    return {
      family: view,
      baby: this.babyView(baby),
      timers,
      todos,
      recent,
      today: day(this.clock.now()),
    };
  }
}
