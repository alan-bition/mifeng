import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import supertest from "supertest";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { FixedClock } from "../src/lib/clock";
import { LocalWechat } from "../src/wechat/adapter";
import { createApp } from "../src/app";
import { db } from "../src/services/database";
import { runReminders } from "../src/jobs/reminders";
import { CareService } from "../src/services/care";
const clock = new FixedClock("2026-09-21T10:00:00+08:00");
const wechat = new LocalWechat();
const app = createApp(clock, wechat);
const api = supertest(app);
let owner = "",
  member = "",
  other = "",
  outsider = "",
  family = "",
  uid = "",
  mid = "",
  oid = "";
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const base = () => `/api/families/${family}`;
const record = (extra: Record<string, unknown> = {}) => ({
  type: "formula_feed",
  amountMl: 120,
  occurredAt: "2026-09-20T12:00:00+08:00",
  note: "",
  intentId: randomUUID(),
  ...extra,
});
async function signed(person: string) {
  const r = await api
    .post("/api/auth/login")
    .send({ code: `local:${person}`, agreed: true })
    .expect(200);
  return r.body as { token: string; user: { id: string } };
}
async function add(token: string) {
  const r = await api
    .post(base() + "/invites")
    .set(auth(owner))
    .expect(200);
  await api
    .post("/api/invites/" + String(r.body.code) + "/join")
    .set(auth(token))
    .expect(200);
}
function create(token: string, name = "测试宝宝") {
  return api
    .post("/api/families")
    .set(auth(token))
    .send({
      name: name + "的家",
      babyName: name,
      birthDate: "2026-08-01",
      defaultFormulaMl: 120,
      intentId: randomUUID(),
    });
}
async function plan() {
  const items = await api.get(base() + "/items").set(auth(owner));
  const item = items.body.find(
    (i: { category: string }) => i.category === "supplement",
  ) as { id: string };
  const members = await api.get(base() + "/members").set(auth(owner));
  const receivers = (members.body as { id: string }[]).map((m) => m.id);
  await api
    .put(base() + "/reminders/" + item.id)
    .set(auth(owner))
    .send({
      enabled: true,
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      time: "09:00",
      receivers,
    })
    .expect(200);
  return { itemId: item.id, receivers };
}
beforeAll(() => {
  const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "54330" ||
    url.pathname !== "/mifeng_test"
  )
    throw new Error("拒绝测试：需要独立 mifeng_test 数据库");
});
beforeEach(async () => {
  await db.$executeRawUnsafe(
    'TRUNCATE "User", "Family" RESTART IDENTITY CASCADE',
  );
  clock.value = "2026-09-21T10:00:00+08:00";
  wechat.calls = [];
  const a = await signed("mom"),
    b = await signed("dad"),
    c = await signed("grandma"),
    d = await signed("guest");
  owner = a.token;
  member = b.token;
  other = c.token;
  outsider = d.token;
  uid = a.user.id;
  mid = b.user.id;
  oid = c.user.id;
  const f = await create(owner);
  expect(f.status).toBe(200);
  family = String(f.body.id);
  await add(member);
  await add(other);
});
afterAll(() => db.$disconnect());
describe("真实 PostgreSQL 与接口", () => {
  it("ENG-01 ENG-02: 契约拒绝额外身份字段和非法输入，响应类型可用", async () => {
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ createdBy: mid }))
      .expect(400);
    await api
      .get(base())
      .set(auth(owner))
      .expect(200)
      .expect((r) => expect(r.body.defaultFormulaMl).toBe(120));
  });
  it("ENG-03: 新连接仍可读取持久记录", async () => {
    const r = await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record())
      .expect(200);
    const second = new PrismaClient();
    try {
      expect(
        (
          await second.careRecord.findUnique({
            where: { id: String(r.body.id) },
          })
        )?.amountMl,
      ).toBe(120);
    } finally {
      await second.$disconnect();
    }
  });
  it("ENG-03: 实际服务进程重启后会话和记录仍可读取", async () => {
    const saved = await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record())
      .expect(200);
    async function start() {
      const child = fork("scripts/test-server.ts", [], {
        execArgv: ["--import", "tsx"],
        silent: true,
        env: { ...process.env, TEST_PORT: "0" },
      });
      const ready = await Promise.race([
        once(child, "message"),
        once(child, "exit").then(() => {
          throw new Error("测试服务提前退出");
        }),
      ]);
      const port = (ready[0] as { port: number }).port;
      return { child, url: `http://127.0.0.1:${port}` };
    }
    async function stop(child: ChildProcess) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
    for (let cycle = 0; cycle < 2; cycle++) {
      const server = await start();
      try {
        const response = await fetch(
          server.url + base() + "/records/" + String(saved.body.id),
          { headers: auth(owner) },
        );
        expect(response.status).toBe(200);
        expect((await response.json()).amountMl).toBe(120);
      } finally {
        await stop(server.child);
      }
    }
  });
  it("SAFE-02: 提交成功后连接中断，再次提交同一意图只保存一次", async () => {
    const input = record();
    const upstream = app.listen(0, "127.0.0.1");
    await once(upstream, "listening");
    const address = upstream.address();
    if (!address || typeof address === "string") throw new Error("无测试端口");
    let committed = false;
    const proxy = createServer(async (_req, res) => {
      const result = await fetch(
        `http://127.0.0.1:${address.port}` + base() + "/records",
        {
          method: "POST",
          headers: { ...auth(owner), "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      await result.arrayBuffer();
      committed = result.status === 200;
      res.destroy();
    }).listen(0, "127.0.0.1");
    await once(proxy, "listening");
    const proxyAddress = proxy.address();
    if (!proxyAddress || typeof proxyAddress === "string")
      throw new Error("无故障注入端口");
    try {
      await expect(
        fetch(`http://127.0.0.1:${proxyAddress.port}`, { method: "POST" }),
      ).rejects.toThrow();
      expect(committed).toBe(true);
      const retried = await api
        .post(base() + "/records")
        .set(auth(owner))
        .send(input)
        .expect(200);
      expect(retried.body.amountMl).toBe(120);
      expect(
        await db.careRecord.count({
          where: { familyId: family, intentId: input.intentId },
        }),
      ).toBe(1);
    } finally {
      proxy.closeAllConnections();
      proxy.close();
      upstream.closeAllConnections();
      upstream.close();
    }
  });
  it("AUTH-01 AUTH-02: 未同意、拒绝授权和错误凭证不签发会话", async () => {
    await api
      .post("/api/auth/login")
      .send({ code: "local:new", agreed: false })
      .expect(400);
    await api
      .post("/api/auth/login")
      .send({ code: "invalid-code", agreed: true })
      .expect(401);
    expect(await db.user.count({ where: { openid: "mock-new" } })).toBe(0);
  });
  it("AUTH-03 FAM-01: 同意图与并发创建仅一个家庭，生命周期额度不恢复", async () => {
    const n = await signed("new");
    const input = {
      name: "新家庭",
      babyName: "小小",
      birthDate: "2026-08-01",
      defaultFormulaMl: 120,
      intentId: randomUUID(),
    };
    const rs = await Promise.all(
      [1, 2].map(() =>
        api.post("/api/families").set(auth(n.token)).send(input),
      ),
    );
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(rs[0]!.body.id).toBe(rs[1]!.body.id);
    await create(n.token).expect(409);
    expect(
      (await api.get("/api/families").set(auth(n.token))).body.canCreate,
    ).toBe(false);
  });
  it("AUTH-02 AUTH-04: 首次业务登录标记只出现一次，重登不强制新建宝宝", async () => {
    const first = await api
      .post("/api/auth/login")
      .send({ code: "local:new", agreed: true })
      .expect(200);
    const next = await api
      .post("/api/auth/login")
      .send({ code: "local:new", agreed: true })
      .expect(200);
    expect(first.body.isNewUser).toBe(true);
    expect(next.body.isNewUser).toBe(false);
    expect(next.body.user.id).toBe(first.body.user.id);
    expect(await db.family.count()).toBe(1);
  });
  it("AUTH-04: 过期、撤销会话被拒，重登不创建重复用户", async () => {
    await api.post("/api/auth/logout").set(auth(member)).expect(200);
    await api.get(base()).set(auth(member)).expect(401);
    const before = await db.user.count();
    const re = await signed("dad");
    expect(re.user.id).toBe(mid);
    expect(await db.user.count()).toBe(before);
    clock.value = "2026-10-21T10:00:00+08:00";
    await api.get(base()).set(auth(re.token)).expect(401);
  });
  it("AUTH-05 FAM-02: 确认邀请前无权限，使用一次、到期边界和撤销", async () => {
    await api.get(base()).set(auth(outsider)).expect(403);
    const i = await api.post(base() + "/invites").set(auth(owner));
    const code = String(i.body.code);
    await api
      .post("/api/invites/" + code + "/join")
      .set(auth(outsider))
      .expect(200);
    await api
      .post("/api/invites/" + code + "/join")
      .set(auth(other))
      .expect(409);
    const j = await api.post(base() + "/invites").set(auth(owner));
    await api
      .delete(base() + "/invites/" + String(j.body.id))
      .set(auth(owner))
      .expect(200);
    await api
      .get("/api/invites/" + String(j.body.code))
      .set(auth(member))
      .expect(409);
    const k = await api.post(base() + "/invites").set(auth(owner));
    clock.value = String(k.body.expiresAt);
    await api
      .get("/api/invites/" + String(k.body.code))
      .set(auth(member))
      .expect(409);
  });
  it("FAM-02: 两位新成员并发确认同一邀请只有一个成功", async () => {
    const n = await signed("new");
    const i = await api.post(base() + "/invites").set(auth(owner));
    const rs = await Promise.all(
      [outsider, n.token].map((t) =>
        api.post("/api/invites/" + String(i.body.code) + "/join").set(auth(t)),
      ),
    );
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("FAM-03 SAFE-03: 所有者可管理全部记录，成员仅本人；非成员及伪造资源拒绝", async () => {
    const r = await api
      .post(base() + "/records")
      .set(auth(member))
      .send(record())
      .expect(200);
    await api
      .delete(base() + "/records/" + String(r.body.id))
      .set(auth(other))
      .expect(403);
    await api
      .delete(base() + "/records/" + String(r.body.id))
      .set(auth(outsider))
      .expect(403);
    await api
      .get(`/api/families/${randomUUID()}/records/${r.body.id}`)
      .set(auth(owner))
      .expect(403);
    await api
      .put(base())
      .set(auth(member))
      .send({
        name: "篡改",
        babyName: "宝宝",
        birthDate: "2026-08-01",
        defaultFormulaMl: 150,
      })
      .expect(403);
    await api
      .delete(base() + "/records/" + String(r.body.id))
      .set(auth(owner))
      .expect(200);
  });
  it("FAM-04: 自己关系可改，移除后立即失权，历史身份保留", async () => {
    const r = await api
      .post(base() + "/records")
      .set(auth(member))
      .send(record());
    const ms = await api.get(base() + "/members").set(auth(owner));
    const m = (ms.body as { id: string; userId: string }[]).find(
      (x) => x.userId === mid,
    )!;
    await api
      .put(base() + "/members/" + m.id)
      .set(auth(member))
      .send({ relationTag: "爸爸" })
      .expect(200);
    await api
      .delete(base() + "/members/" + m.id)
      .set(auth(owner))
      .expect(200);
    await api
      .delete(base() + "/records/" + String(r.body.id))
      .set(auth(member))
      .expect(403);
    await api
      .get(base() + "/records/" + String(r.body.id))
      .set(auth(owner))
      .expect(200)
      .expect((x) => expect(x.body.creator).toBe("爸爸"));
  });
  it("FAM-05: 转让前不可退出，转让后新权限生效且原创建额度不恢复", async () => {
    await api
      .post(base() + "/leave")
      .set(auth(owner))
      .expect(409);
    await api
      .post(base() + "/transfer")
      .set(auth(owner))
      .send({ userId: mid })
      .expect(200);
    await api
      .post(base() + "/leave")
      .set(auth(owner))
      .expect(200);
    await api.get(base()).set(auth(owner)).expect(403);
    await api
      .post(base() + "/invites")
      .set(auth(member))
      .expect(200);
    await create(owner).expect(409);
  });
  it("FAM-06 PREF-04: 有计时不能归档，归档全部写入及偏好拒绝", async () => {
    await api.post(base() + "/leave").set(auth(member));
    await api.post(base() + "/leave").set(auth(other));
    await api
      .put(base() + "/preference")
      .set(auth(owner))
      .send({ mode: "formula_plus_breast" })
      .expect(200);
    const t = await api
      .post(base() + "/timers")
      .set(auth(owner))
      .send({ type: "sleep" });
    await api
      .post(base() + "/archive")
      .set(auth(owner))
      .expect(409);
    await api
      .post(base() + "/timers/" + String(t.body.id) + "/cancel")
      .set(auth(owner))
      .send({ version: 1 })
      .expect(200);
    await api
      .post(base() + "/archive")
      .set(auth(owner))
      .expect(200);
    await api
      .get(base())
      .set(auth(owner))
      .expect(200)
      .expect((r) => expect(r.body.mode).toBe("formula_plus_breast"));
    await api
      .put(base() + "/preference")
      .set(auth(owner))
      .send({ mode: "formula_only" })
      .expect(403);
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record())
      .expect(403);
    await create(owner).expect(409);
  });
  it("FAM-07 PREF-04: 不同用户和家庭的偏好及数据隔离", async () => {
    const f2 = await create(member, "小满");
    await api
      .put(base() + "/preference")
      .set(auth(member))
      .send({ mode: "formula_plus_breast" });
    expect((await api.get(base()).set(auth(owner))).body.mode).toBe(
      "formula_only",
    );
    expect(
      (await api.get("/api/families/" + String(f2.body.id)).set(auth(member)))
        .body.mode,
    ).toBe("formula_only");
    await api
      .get("/api/families/" + String(f2.body.id))
      .set(auth(owner))
      .expect(403);
  });
  it("PREF-01 PREF-02 PREF-03: 出生日期校验、月龄跨月、常用奶量独立", async () => {
    await api
      .put(base())
      .set(auth(owner))
      .send({
        name: "家",
        babyName: "甜甜",
        birthDate: "2099-01-01",
        defaultFormulaMl: 0,
      })
      .expect(400);
    const s = new CareService(new FixedClock("2026-10-01T00:00:00+08:00"));
    expect((await s.family(uid, family)).age).toBe("2 个月");
    const r = await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ amountMl: 100 }));
    await api
      .put(base())
      .set(auth(owner))
      .send({
        name: "家",
        babyName: "甜甜",
        birthDate: "2026-08-01",
        defaultFormulaMl: 150,
      })
      .expect(200);
    expect(
      (await api.get(base() + "/records/" + String(r.body.id)).set(auth(owner)))
        .body.amountMl,
    ).toBe(100);
  });
  it.each([
    "formula_feed",
    "breast_feed",
    "supplement",
    "temperature",
    "stool",
    "diaper_rash",
    "care",
    "sleep",
  ])("REC-01 REC-02: %s 新增、详情、编辑与软删除", async (type) => {
    const items = (await api.get(base() + "/items").set(auth(owner))).body as {
      id: string;
      category: string;
    }[];
    const b = record({
      type,
      amountMl: 120,
      startAt: "2026-09-20T10:00:00+08:00",
      endAt: "2026-09-20T10:20:00+08:00",
      temperatureC: 36.5,
      stoolAmount: "一般",
      rashState: "有",
      itemId: items.find(
        (i) => i.category === (type === "care" ? "care" : "supplement"),
      )!.id,
    });
    const r = await api
      .post(base() + "/records")
      .set(auth(member))
      .send(b)
      .expect(200);
    const edit = await api
      .put(base() + "/records/" + String(r.body.id))
      .set(auth(owner))
      .send({ ...b, note: "修改备注", version: 1 })
      .expect(200);
    expect(edit.body.createdBy).toBe(mid);
    expect(edit.body.lastModifiedBy).toBe(uid);
    await api
      .delete(base() + "/records/" + String(r.body.id))
      .set(auth(member))
      .expect(200);
    await api
      .get(base() + "/records/" + String(r.body.id))
      .set(auth(owner))
      .expect(404);
  });
  it("REC-03 REC-04: 大便三种量、红屁屁三态及非法输入", async () => {
    for (const amount of ["多", "一般", "少"])
      for (const rash of ["有", "无", "未标记"])
        await api
          .post(base() + "/records")
          .set(auth(member))
          .send(record({ type: "stool", stoolAmount: amount, rashState: rash }))
          .expect(200)
          .expect((r) => expect(r.body.rashState).toBe(rash));
    await api
      .post(base() + "/records")
      .set(auth(member))
      .send(record({ type: "stool" }))
      .expect(400);
    await api
      .post(base() + "/records")
      .set(auth(member))
      .send(record({ type: "stool", stoolAmount: "错误" }))
      .expect(400);
  });
  it("REC-05: 自定义项目可记录，跨家庭项目不能引用", async () => {
    const i = await api
      .post(base() + "/items")
      .set(auth(owner))
      .send({ category: "care", name: "抚触" })
      .expect(200);
    await api
      .post(base() + "/records")
      .set(auth(member))
      .send(record({ type: "care", itemId: i.body.id }))
      .expect(200);
    const f2 = await create(member);
    await api
      .post("/api/families/" + String(f2.body.id) + "/records")
      .set(auth(member))
      .send(record({ type: "care", itemId: i.body.id }))
      .expect(400);
  });
  it.each(["breast_feed", "sleep"])(
    "TIMER-01 TIMER-02 TIMER-03 SAFE-02: %s 并发开始和结束只产生一条记录，归属不改写",
    async (type) => {
      const starts = await Promise.all(
        [member, other].map((t) =>
          api
            .post(base() + "/timers")
            .set(auth(t))
            .send({ type }),
        ),
      );
      expect(starts.map((r) => r.status).sort()).toEqual([200, 409]);
      const t = starts.find((r) => r.status === 200)!;
      clock.value = "2026-09-21T10:20:00+08:00";
      const finished = await Promise.all(
        [owner, member, other].map((token) =>
          api
            .post(base() + "/timers/" + String(t.body.id) + "/finish")
            .set(auth(token))
            .send({ version: 1 }),
        ),
      );
      expect(finished.every((r) => r.status === 200)).toBe(true);
      expect(new Set(finished.map((r) => r.body.id)).size).toBe(1);
      expect(new Set(finished.map((r) => r.body.lastModifiedBy)).size).toBe(1);
      expect(
        await db.careRecord.count({ where: { timerId: String(t.body.id) } }),
      ).toBe(1);
    },
  );
  it("TIMER-04: 取消权限及非法补录，取消不生成记录", async () => {
    const t = await api
      .post(base() + "/timers")
      .set(auth(member))
      .send({ type: "breast_feed" });
    await api
      .post(base() + "/timers/" + String(t.body.id) + "/cancel")
      .set(auth(other))
      .send({ version: 1 })
      .expect(403);
    await api
      .post(base() + "/timers/" + String(t.body.id) + "/cancel")
      .set(auth(owner))
      .send({ version: 1 })
      .expect(200);
    expect(await db.careRecord.count()).toBe(0);
    await api
      .post(base() + "/records")
      .set(auth(member))
      .send(
        record({
          type: "sleep",
          startAt: "2026-09-20T11:00:00+08:00",
          endAt: "2026-09-20T10:00:00+08:00",
        }),
      )
      .expect(400);
  });
  it("STAT-01 STAT-03: 220毫升、2次奶粉及30分钟亲喂，编辑删除重算", async () => {
    for (const ml of [100, 120])
      await api
        .post(base() + "/records")
        .set(auth(owner))
        .send(record({ amountMl: ml }));
    for (const minutes of [10, 20])
      await api
        .post(base() + "/records")
        .set(auth(owner))
        .send(
          record({
            type: "breast_feed",
            startAt: "2026-09-20T10:00:00+08:00",
            endAt: `2026-09-20T10:${minutes}:00+08:00`,
          }),
        );
    const stats = await api
      .get(base() + "/stats?date=2026-09-20&period=day")
      .set(auth(owner))
      .expect(200);
    expect(stats.body.total).toEqual({
      date: "2026-09-20",
      formulaMl: 220,
      formulaCount: 2,
      breastCount: 2,
      breastMinutes: 30,
    });
    expect(stats.body.formulaRecords).toHaveLength(2);
    expect(
      stats.body.formulaRecords
        .map((v: { amountMl: number }) => v.amountMl)
        .sort((a: number, b: number) => a - b),
    ).toEqual([100, 120]);
    const r = (
      await api.get(base() + "/records?type=formula_feed").set(auth(owner))
    ).body.records[0];
    const remaining = stats.body.formulaRecords.filter(
      (entry: { id: string }) => entry.id !== r.id,
    );
    await api.delete(base() + "/records/" + String(r.id)).set(auth(owner));
    expect(
      (await api.get(base() + "/stats?date=2026-09-20").set(auth(owner))).body
        .total.formulaCount,
    ).toBe(1);
    const afterDelete = await api
      .get(base() + "/stats?date=2026-09-20")
      .set(auth(owner));
    expect(afterDelete.body.formulaRecords).toHaveLength(1);
    expect(afterDelete.body.formulaRecords).toEqual(remaining);
    expect(afterDelete.body.total.formulaMl).toBe(220 - r.amountMl);
  });
  it("STAT-02: 周日23:50至周一00:20拆分10/20分钟，次数只在开始日", async () => {
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(
        record({
          type: "breast_feed",
          startAt: "2026-09-20T23:50:00+08:00",
          endAt: "2026-09-21T00:20:00+08:00",
        }),
      );
    for (const [date, minutes, count] of [
      ["2026-09-20", 10, 1],
      ["2026-09-21", 20, 0],
    ])
      for (const period of ["day", "week"]) {
        const r = await api
          .get(base() + `/stats?date=${date}&period=${period}`)
          .set(auth(owner));
        expect(r.body.total.breastMinutes).toBe(minutes);
        expect(r.body.total.breastCount).toBe(count);
      }
  });
  it("STAT-04: 非喂养及未完成计时不进入统计", async () => {
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ type: "stool", stoolAmount: "一般" }));
    await api
      .post(base() + "/timers")
      .set(auth(owner))
      .send({ type: "sleep" });
    const r = await api.get(base() + "/stats?date=2026-09-20").set(auth(owner));
    expect(r.body.total).toEqual({
      date: "2026-09-20",
      formulaMl: 0,
      formulaCount: 0,
      breastCount: 0,
      breastMinutes: 0,
    });
  });
  it("REM-01 REM-02 REM-03: 计划权限、当日勾选、记录与手动完成派生、跨零点拒绝", async () => {
    const p = await plan();
    await api
      .put(base() + "/reminders/" + p.itemId)
      .set(auth(member))
      .send({
        enabled: true,
        weekdays: [1],
        time: "09:00",
        receivers: p.receivers,
      })
      .expect(403);
    await api
      .put(base() + "/todos/" + p.itemId)
      .set(auth(member))
      .send({ date: "2026-09-20", completed: true })
      .expect(400);
    await api
      .put(base() + "/todos/" + p.itemId)
      .set(auth(member))
      .send({ date: "2026-09-21", completed: true })
      .expect(200);
    expect(await db.careRecord.count()).toBe(0);
    const r = await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(
        record({
          type: "supplement",
          occurredAt: "2026-09-21T09:00:00+08:00",
          itemId: p.itemId,
        }),
      );
    expect(
      (await api.get(base() + "/todos").set(auth(owner))).body[0].state,
    ).toBe("recorded");
    await api
      .put(base() + "/todos/" + p.itemId)
      .set(auth(owner))
      .send({ date: "2026-09-21", completed: false });
    await api.delete(base() + "/records/" + String(r.body.id)).set(auth(owner));
    expect(
      (await api.get(base() + "/todos").set(auth(owner))).body[0].state,
    ).toBe("pending");
    clock.value = "2026-09-22T00:00:00+08:00";
    await api
      .put(base() + "/todos/" + p.itemId)
      .set(auth(owner))
      .send({ date: "2026-09-21", completed: false })
      .expect(400);
  });
  it("REM-04 REM-05: 并发重复调度每天仅一轮、每成员一次；失败超时不重试", async () => {
    const p = await plan();
    await db.member.updateMany({
      where: { familyId: family },
      data: { subscribed: true },
    });
    await db.member.update({
      where: { id: p.receivers[1]! },
      data: { sendOutcome: "timeout" },
    });
    await db.member.update({
      where: { id: p.receivers[2]! },
      data: { sendOutcome: "failed" },
    });
    await Promise.all([
      runReminders(clock, wechat),
      runReminders(clock, wechat),
    ]);
    await runReminders(clock, wechat);
    expect(await db.reminderRound.count()).toBe(1);
    expect(wechat.calls.length).toBe(3);
    expect((await db.delivery.findMany()).map((d) => d.status).sort()).toEqual([
      "failed",
      "sent",
      "timeout",
    ]);
  });
  it("REM-04: 接收成员快照冻结、未授权跳过、变更次日生效", async () => {
    const p = await plan();
    await db.member.update({
      where: { id: p.receivers[0]! },
      data: { subscribed: true },
    });
    await runReminders(clock, wechat);
    await api
      .put(base() + "/reminders/" + p.itemId)
      .set(auth(owner))
      .send({
        enabled: true,
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        time: "09:00",
        receivers: [p.receivers[1]],
      });
    await runReminders(clock, wechat);
    expect((await db.reminderRound.findFirstOrThrow()).receivers).toEqual(
      p.receivers,
    );
    expect(wechat.calls.length).toBe(1);
    clock.value = "2026-09-22T10:00:00+08:00";
    await runReminders(clock, wechat);
    expect(await db.reminderRound.count()).toBe(2);
  });
  it("REM-06: 完成封存后撤销不补发，归档不发送", async () => {
    const p = await plan();
    await api
      .put(base() + "/todos/" + p.itemId)
      .set(auth(owner))
      .send({ date: "2026-09-21", completed: true });
    await runReminders(clock, wechat);
    await api
      .put(base() + "/todos/" + p.itemId)
      .set(auth(owner))
      .send({ date: "2026-09-21", completed: false });
    await runReminders(clock, wechat);
    expect(wechat.calls.length).toBe(0);
    expect((await db.reminderRound.findFirstOrThrow()).status).toBe(
      "skipped_done",
    );
    await api.post(base() + "/leave").set(auth(member));
    await api.post(base() + "/leave").set(auth(other));
    await api.post(base() + "/archive").set(auth(owner));
    clock.value = "2026-09-22T10:00:00+08:00";
    await runReminders(clock, wechat);
    expect(await db.reminderRound.count()).toBe(1);
  });
  it("SAFE-01 SAFE-02: 相同提交意图重试只保存一次、结构化错误", async () => {
    const b = record();
    const rs = await Promise.all(
      [1, 2, 3].map(() =>
        api
          .post(base() + "/records")
          .set(auth(member))
          .send(b),
      ),
    );
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await db.careRecord.count()).toBe(1);
    const bad = await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ amountMl: -1 }))
      .expect(400);
    expect(bad.body.code).toBe("VALIDATION");
    expect(bad.body.details.amountMl).toBeDefined();
  });
  it("SAFE-05: 不采集手机号，数据库仅存会话摘要，业务接口不泄露凭证", async () => {
    const user = await db.user.findUniqueOrThrow({ where: { id: uid } });
    expect(user.phoneDigest).toBeNull();
    const session = await db.session.findFirstOrThrow({
      where: { userId: uid },
    });
    expect(session.tokenHash).not.toBe(owner);
    const r = await api.get(base() + "/members").set(auth(owner));
    expect(JSON.stringify(r.body)).not.toMatch(
      /phone|openid|token|session_key/,
    );
  });

  it("TIMER-01 TIMER-04 FAM-04: 结束者不获得记录编辑权，失去成员资格的发起者不能取消", async () => {
    const t = await api
      .post(base() + "/timers")
      .set(auth(member))
      .send({ type: "sleep" });
    const r = await api
      .post(base() + "/timers/" + String(t.body.id) + "/finish")
      .set(auth(other))
      .send({ version: 1 })
      .expect(200);
    expect(r.body.createdBy).toBe(mid);
    expect(r.body.lastModifiedBy).toBe(oid);
    await api
      .delete(base() + "/records/" + String(r.body.id))
      .set(auth(other))
      .expect(403);
    const active = await api
      .post(base() + "/timers")
      .set(auth(member))
      .send({ type: "breast_feed" });
    await api.post(base() + "/leave").set(auth(member));
    await api
      .post(base() + "/timers/" + String(active.body.id) + "/cancel")
      .set(auth(member))
      .send({ version: 1 })
      .expect(403);
    await api
      .post(base() + "/timers/" + String(active.body.id) + "/cancel")
      .set(auth(owner))
      .send({ version: 1 })
      .expect(200);
  });
  it("REC-02 STAT-03: 日期与类型组合筛选，移到新日期后旧日统计清零", async () => {
    const r = await api
      .post(base() + "/records")
      .set(auth(member))
      .send(record());
    await api
      .put(base() + "/records/" + String(r.body.id))
      .set(auth(member))
      .send(
        record({
          version: 1,
          occurredAt: "2026-09-19T08:00:00+08:00",
          amountMl: 100,
        }),
      )
      .expect(200);
    const old = await api
      .get(base() + "/records?date=2026-09-20&type=formula_feed")
      .set(auth(owner));
    expect(old.body.records).toHaveLength(0);
    const current = await api
      .get(base() + "/records?date=2026-09-19&type=formula_feed")
      .set(auth(owner));
    expect(current.body.records).toHaveLength(1);
    expect(
      (await api.get(base() + "/stats?date=2026-09-20").set(auth(owner))).body
        .total.formulaMl,
    ).toBe(0);
  });
  it("REM-01 REM-05: 关闭及非计划日不发送，模板不可用单独记录且不重试", async () => {
    const p = await plan();
    await db.member.updateMany({
      where: { familyId: family },
      data: { subscribed: true, sendOutcome: "template_unavailable" },
    });
    await api
      .put(base() + "/reminders/" + p.itemId)
      .set(auth(owner))
      .send({
        enabled: false,
        weekdays: [1],
        time: "09:00",
        receivers: p.receivers,
      });
    await runReminders(clock, wechat);
    expect(wechat.calls).toHaveLength(0);
    await api
      .put(base() + "/reminders/" + p.itemId)
      .set(auth(owner))
      .send({
        enabled: true,
        weekdays: [2],
        time: "09:00",
        receivers: p.receivers,
      });
    await runReminders(clock, wechat);
    expect(wechat.calls).toHaveLength(0);
    clock.value = "2026-09-22T10:00:00+08:00";
    await runReminders(clock, wechat);
    await runReminders(clock, wechat);
    expect(wechat.calls).toHaveLength(3);
    expect(
      (await db.delivery.findMany()).every(
        (d) => d.status === "template_unavailable",
      ),
    ).toBe(true);
  });
  it("SAFE-02: 已使用提交意图更改内容不能悄悄重复保存", async () => {
    const b = record();
    await api
      .post(base() + "/records")
      .set(auth(member))
      .send(b)
      .expect(200);
    await api
      .post(base() + "/records")
      .set(auth(member))
      .send({ ...b, amountMl: 90 })
      .expect(409);
    expect(await db.careRecord.count()).toBe(1);
  });
  it("BABY-01 BABY-02 STAT-INS: 同一家庭宝宝资料、记录与趋势按宝宝隔离", async () => {
    const first = (await api.get(base() + "/babies").set(auth(owner)))
      .body as Array<{
      id: string;
    }>;
    const created = await api
      .post(base() + "/babies")
      .set(auth(owner))
      .send({
        name: "二宝",
        birthDate: "2026-09-01",
        defaultFormulaMl: 90,
        intentId: randomUUID(),
      })
      .expect(200);
    const second = String(created.body.id);
    expect(
      (await api.get(base() + "/items?babyId=" + second).set(auth(owner))).body,
    ).toHaveLength(4);
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ babyId: first[0]!.id, amountMl: 120 }))
      .expect(200);
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ babyId: second, amountMl: 90 }))
      .expect(200);
    const firstStats = await api
      .get(base() + "/stats?date=2026-09-20&babyId=" + first[0]!.id)
      .set(auth(owner))
      .expect(200);
    const secondStats = await api
      .get(base() + "/stats?date=2026-09-20&babyId=" + second)
      .set(auth(owner))
      .expect(200);
    expect(firstStats.body.total.formulaMl).toBe(120);
    expect(secondStats.body.total.formulaMl).toBe(90);
    const insight = await api
      .get(base() + "/insights?endDate=2026-09-20&window=7&babyId=" + second)
      .set(auth(owner))
      .expect(200);
    expect(insight.body.baby.id).toBe(second);
    expect(insight.body.totals.formulaMl).toBe(90);
  });
  it("BABY-03 BABY-04: 归档宝宝保留历史且拒绝写入，至少保留一个活动宝宝", async () => {
    const created = await api
      .post(base() + "/babies")
      .set(auth(owner))
      .send({
        name: "待归档宝宝",
        birthDate: "2026-09-01",
        defaultFormulaMl: 90,
        intentId: randomUUID(),
      })
      .expect(200);
    const id = String(created.body.id);
    await api
      .post(base() + "/babies/" + id + "/archive")
      .set(auth(owner))
      .expect(200);
    await api
      .post(base() + "/records")
      .set(auth(owner))
      .send(record({ babyId: id }))
      .expect(403);
    expect(
      (await api.get(base() + "/records?babyId=" + id).set(auth(owner))).body
        .records,
    ).toHaveLength(0);
    const babies = (await api.get(base() + "/babies").set(auth(owner))).body;
    expect(babies.find((b: { id: string }) => b.id === id).archived).toBe(true);
    const active = babies.filter((b: { archived: boolean }) => !b.archived);
    expect(active.length).toBeGreaterThanOrEqual(1);
  });
});
