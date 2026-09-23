import { sourceHash } from "./source-hash.mjs";
const started = new Date().toISOString();
import automator from "miniprogram-automator";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const fixture = JSON.parse(
  await fs.readFile("docs/reports/ui-fixture.json", "utf8"),
);
const mini = await automator.connect({
  wsEndpoint: process.env.MINIPROGRAM_WS ?? "ws://127.0.0.1:9420",
});
try {
  await mini.reLaunch("/pages/login/index");
} catch (error) {
  if (!String(error).includes("timeout waiting for automator response"))
    throw error;
  await mini.reLaunch("/pages/login/index");
}
const results = [];
const errors = [];
mini.on("exception", (e) => errors.push(String(e.message ?? e)));
const api = "http://127.0.0.1:4319/api";
async function poll(fn, timeout = 7000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(
    "页面状态未按期更新: " +
      JSON.stringify(
        await mini.evaluate(function () {
          return getCurrentPages().map((p) => ({
            route: p.route,
            error: p.data.error,
            record: p.data.record?.note,
            form: p.data.form?.note,
          }));
        }),
      ),
  );
}
async function call(path, token, method = "GET", data) {
  const r = await fetch(api + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const b = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${b.message}`);
  return b;
}
const mom = await call("/auth/login", "", "POST", {
  code: "local:mom",
  phoneCode: "local-phone",
  agreed: true,
});
const dad = await call("/auth/login", "", "POST", {
  code: "local:dad",
  phoneCode: "local-phone",
  agreed: true,
});
const family = "/families/" + fixture.familyId;
async function visibleAction(label) {
  const id = crypto.randomUUID();
  await fs.writeFile(
    "docs/reports/ui-action.json",
    JSON.stringify({ id, label, status: "pending" }),
  );
  console.log("等待实际界面点击:", label);
  const start = Date.now();
  while (Date.now() - start < 180000) {
    const result = JSON.parse(
      await fs.readFile("docs/reports/ui-action.json", "utf8"),
    );
    if (result.id === id && result.status === "done") return;
    if (result.id === id && result.status === "failed")
      throw new Error(result.reason);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("实际界面点击未完成：" + label);
}
async function action(page, selector, label) {
  if (process.env.UI_BRIDGE === "1") await visibleAction(label);
  else await (await page.$(selector)).tap();
}
let caseNumber = 0;
async function test(id, name, fn) {
  caseNumber++;
  if (
    process.env.UI_TESTS &&
    !process.env.UI_TESTS.split(",").includes(String(caseNumber))
  )
    return;
  const start = Date.now();
  try {
    await fn();
    results.push({ id, name, status: "passed", ms: Date.now() - start });
  } catch (e) {
    results.push({
      id,
      name,
      status: "failed",
      error: String(e),
      ms: Date.now() - start,
    });
    await mini
      .screenshot({ path: `docs/design/native/failure-${results.length}.png` })
      .catch(() => {});
  }
  console.log(results.at(-1));
  await fs.writeFile(
    process.env.UI_TESTS
      ? "docs/reports/native-tests.patch.json"
      : "docs/reports/native-tests.json",
    JSON.stringify({ results, errors }, null, 2),
  );
}
async function freshLogin(index = 0) {
  await mini.callWxMethod("removeStorageSync", "mifeng.session");
  await mini.evaluate(() => {
    getApp().onLaunch({ query: {} });
  });
  await mini.reLaunch("/pages/login/index");
  let p = await mini.currentPage();
  await mini.mockWxMethod("showActionSheet", { tapIndex: index });
  await p.callMethod("agreement", { detail: { value: ["agreed"] } });
  await p.callMethod("login");
  await poll(async () => !(await mini.currentPage()).path.includes("login"));
  return mini.currentPage();
}
try {
  // A real app reload resets module state; local API session uses the test database only.
  await mini.callWxMethod("setStorageSync", "mifeng.session", {
    token: mom.token,
    user: mom.user,
  });
  await mini.evaluate(() => {
    getApp().onLaunch({ query: {} });
  });
  await test(
    "AUTH-04 UI-01",
    "会话恢复后进入已有家庭，不重复设置",
    async () => {
      await mini.reLaunch("/pages/login/index");
      await poll(
        async () => (await mini.currentPage()).path === "pages/home/index",
      );
      const p = await mini.currentPage();
      await poll(async () => !!(await p.data("home")));
      assert.equal((await p.data("home")).family.id, fixture.familyId);
      await mini.screenshot({ path: "docs/design/native/qa-home.png" });
    },
  );
  await test(
    "FAM-08 TIMER-01 TIMER-02 TIMER-03 TIMER-04",
    "另一成员开始、结束、取消两类计时后5秒内自动更新真实首页",
    async () => {
      const p = await mini.switchTab("/pages/home/index");
      for (const type of ["breast_feed", "sleep"]) {
        let active = (await call(family + "/timers", dad.token)).find(
          (t) => t.type === type,
        );
        if (active)
          await call(
            family + `/timers/${active.id}/cancel`,
            mom.token,
            "POST",
            { version: active.version },
          );
        await poll(
          async () =>
            !(await p.data("home")).timers.some((t) => t.type === type),
          5000,
        );
        for (const action of ["finish", "cancel"]) {
          const start = Date.now();
          const t = await call(family + "/timers", dad.token, "POST", { type });
          await poll(
            async () =>
              (await p.data("home")).timers.some((x) => x.id === t.id),
            5000,
          );
          assert.ok(Date.now() - start < 5000);
          await call(family + `/timers/${t.id}/${action}`, mom.token, "POST", {
            version: t.version,
          });
          await poll(
            async () =>
              !(await p.data("home")).timers.some((x) => x.id === t.id),
            5000,
          );
        }
      }
    },
  );
  await test(
    "FAM-08 REM-02 REM-03",
    "跨成员手动完成和撤销5秒内更新首页",
    async () => {
      const p = await mini.switchTab("/pages/home/index");
      const todos = await call(family + "/todos", mom.token);
      const t = todos.find((t) => t.state === "pending");
      assert.ok(t);
      await call(family + "/todos/" + t.itemId, dad.token, "PUT", {
        date: fixture.date,
        completed: true,
      });
      await poll(
        async () =>
          (await p.data("completed")).some((x) => x.itemId === t.itemId),
        5000,
      );
      await call(family + "/todos/" + t.itemId, dad.token, "PUT", {
        date: fixture.date,
        completed: false,
      });
      await poll(
        async () =>
          (await p.data("pending")).some((x) => x.itemId === t.itemId),
        5000,
      );
    },
  );
  await test(
    "REC-01 REC-03 REC-04 SAFE-01",
    "大便默认一般，缺值错误紧邻字段且保留备注，修正可真实保存",
    async () => {
      const p = await mini.reLaunch("/pages/record-form/index?type=stool");
      await poll(
        async () =>
          (await p.data("items")) !== undefined &&
          !!(await p.data("form")).intentId,
      );
      await p.waitFor("textarea");
      assert.equal((await p.data("form")).stoolAmount, "一般");
      await (await p.$("textarea")).input("字段错误后保留的虚构备注");
      await p.setData({
        "form.stoolAmount": "",
        "form.date": fixture.date,
        "form.time": "09:30",
      });
      await p.callMethod("save");
      assert.equal((await p.data("fieldErrors")).stoolAmount, "请选择大便量");
      assert.equal((await p.data("form")).note, "字段错误后保留的虚构备注");
      await mini.screenshot({ path: "docs/design/native/qa-stool-error.png" });
      await p.callMethod("stool", { detail: { value: "一般" } });
      await p.callMethod("save");
      await poll(
        async () => (await mini.currentPage()).path === "pages/records/index",
      );
      const list = await call(family + "/records?type=stool", mom.token);
      assert.equal(list.records[0].note, "字段错误后保留的虚构备注");
      assert.equal(list.records[0].rashState, "未标记");
    },
  );
  await test(
    "PREF-03 REC-01 REC-05 UI-02",
    "八类原生表单均通过真实接口保存并可读取详情",
    async () => {
      for (const type of [
        "formula_feed",
        "breast_feed",
        "supplement",
        "temperature",
        "stool",
        "diaper_rash",
        "care",
        "sleep",
      ]) {
        const p = await mini.reLaunch("/pages/record-form/index?type=" + type);
        await p.waitFor(".page");
        await poll(
          async () =>
            (await p.data("type")) === type &&
            (await p.data("items")).length >=
              (["supplement", "care"].includes(type) ? 1 : 0),
        );
        await new Promise((r) => setTimeout(r, 100));
        await p.setData({
          manual: true,
          "form.date": fixture.date,
          "form.time": "09:00",
          "form.endDate": fixture.date,
          "form.endTime": "09:20",
          "form.amount": "100",
          "form.temperature": "36.5",
          "form.rashState": "有",
          "form.note": "八类表单-" + type,
        });
        await p.callMethod("save");
        assert.equal(await p.data("error"), "");
        await poll(
          async () => (await mini.currentPage()).path === "pages/records/index",
        );
        const list = await call(family + "/records?type=" + type, mom.token);
        assert.ok(list.records.some((r) => r.note === "八类表单-" + type));
      }
    },
  );
  await test(
    "STAT-01 STAT-04 UI-05",
    "统计双模式与服务端数据一致，无非喂养统计",
    async () => {
      const p = await mini.switchTab("/pages/stats/index");
      await p.callMethod("date", { detail: { value: fixture.date } });
      await poll(async () => !!(await p.data("stats")));
      await p.callMethod("mode", { detail: { value: "formula_plus_breast" } });
      const s = await call(family + "/stats?date=" + fixture.date, mom.token);
      assert.deepEqual((await p.data("stats")).total, s.total);
      assert.equal(await p.data("mode"), "formula_plus_breast");
      await mini.screenshot({ path: "docs/design/native/qa-stats.png" });
    },
  );
  await test("SAFE-04", "家庭切换清理旧草稿，返回后不恢复旧输入", async () => {
    await mini.callWxMethod("setStorageSync", "mifeng.session", {
      token: dad.token,
      user: dad.user,
    });
    await mini.evaluate(() => {
      getApp().onLaunch({ query: {} });
    });
    const p = await mini.reLaunch("/pages/record-form/index?type=temperature");
    await p.waitFor("textarea");
    await (await p.$("textarea")).input("必须清理的旧家庭草稿");
    const newUser = await call("/auth/login", "", "POST", {
      code: "local:aunt",
      phoneCode: "local-phone",
      agreed: true,
    });
    await mini.callWxMethod("setStorageSync", "mifeng.session", {
      token: newUser.token,
      user: newUser.user,
    });
    await mini.evaluate(() => {
      getApp().onLaunch({ query: {} });
    });
    const familyPage = await mini.reLaunch("/pages/mine/family/index");
    await poll(async () => (await familyPage.data("families")).length === 2);
    await familyPage.callMethod("select", {
      currentTarget: { dataset: { id: fixture.otherFamilyId } },
    });
    await familyPage.callMethod("select", {
      currentTarget: { dataset: { id: fixture.familyId } },
    });
    const form = await mini.reLaunch(
      "/pages/record-form/index?type=temperature",
    );
    await form.waitFor("textarea");
    assert.equal((await form.data("form")).note, "");
  });
  await test(
    "SAFE-05",
    "令牌不进入页面数据，客户端不保留微信临时凭证",
    async () => {
      const p = await mini.currentPage();
      const text = JSON.stringify(await p.data());
      assert.ok(!text.includes(mom.token) && !text.includes(dad.token));
      const info = await mini.callWxMethod("getStorageInfoSync");
      for (const key of info.keys) {
        const v = JSON.stringify(
          await mini.callWxMethod("getStorageSync", key),
        );
        if (key !== "mifeng.session") assert.ok(!v.includes("local-phone"));
      }
    },
  );
  await test(
    "UI-01 UI-02",
    "全部页面可打开且无业务错误，保留四项原生导航",
    async () => {
      const app = JSON.parse(await fs.readFile("Frontend/app.json", "utf8"));
      assert.equal(app.tabBar.list.length, 4);
      for (const path of [
        "pages/records/index",
        "pages/stats/index",
        "pages/mine/index",
        "pages/mine/family/index",
        "pages/mine/reminders/index",
        "pages/mine/baby/index",
        "pages/mine/preferences/index",
      ]) {
        const p = await mini.reLaunch("/" + path);
        await p.waitFor(".page");
        await new Promise((r) => setTimeout(r, 150));
        assert.ok(!(await p.data("error")));
        await mini.screenshot({
          path:
            "docs/design/native/final-" +
            path.split("/").slice(1, -1).join("-") +
            ".png",
        });
      }
    },
  );
  await test(
    "AUTH-01 AUTH-02 AUTH-03 SAFE-04",
    "新用户协议门槛、首次设置失败保留和重新进入恢复",
    async () => {
      await mini.callWxMethod("removeStorageSync", "mifeng.session");
      await mini.evaluate(() => {
        getApp().onLaunch({ query: {} });
      });
      const loginPage = await mini.reLaunch("/pages/login/index");
      await loginPage.callMethod("login");
      assert.equal(await loginPage.data("agreed"), false);
      assert.match(await loginPage.data("error"), /请先阅读/);
      const setup = await freshLogin(4);
      assert.equal(setup.path, "pages/setup/index");
      await setup.callMethod("input", {
        currentTarget: { dataset: { field: "birthDate" } },
        detail: { value: "2026-08-01" },
      });
      await setup.callMethod("input", {
        currentTarget: { dataset: { field: "amount" } },
        detail: { value: "150" },
      });
      const fault = await fetch(
        "http://127.0.0.1:4319/__test__/fail-family-once",
        { method: "POST" },
      );
      assert.equal(fault.status, 200);
      await setup.callMethod("save");
      assert.equal((await mini.currentPage()).path, "pages/setup/index");
      assert.equal(await setup.data("birthDate"), "2026-08-01");
      assert.equal(await setup.data("amount"), "150");
      assert.match(await setup.data("error"), /暂时不可用/);
      await mini.screenshot({
        path: "docs/design/native/qa-setup-server-error.png",
      });
      await mini.reLaunch("/pages/login/index");
      await poll(
        async () => (await mini.currentPage()).path === "pages/setup/index",
      );
      const recovered = await mini.currentPage();
      assert.equal(await recovered.data("amount"), "150");
      await recovered.callMethod("save");
      await poll(
        async () => (await mini.currentPage()).path === "pages/home/index",
      );
      const user = await mini.callWxMethod("getStorageSync", "mifeng.session");
      const families = await call("/families", user.token);
      assert.equal(families.families.length, 1);
      assert.equal(families.families[0].defaultFormulaMl, 150);
    },
  );
  await test(
    "AUTH-05 FAM-02 UI-01",
    "邀请用户先确认加入，登录不代替加入，也不创建新宝宝",
    async () => {
      await mini.callWxMethod("removeStorageSync", "mifeng.session");
      await mini.evaluate(function () {
        getApp().onLaunch({ query: {} });
      });
      await mini.reLaunch("/pages/invite/index?invite=" + fixture.invitation);
      await poll(
        async () => (await mini.currentPage()).path === "pages/login/index",
      );
      const login = await mini.currentPage();
      await mini.mockWxMethod("showActionSheet", { tapIndex: 2 });
      await login.callMethod("agreement", { detail: { value: ["agreed"] } });
      await login.callMethod("login");
      await poll(
        async () => (await mini.currentPage()).path === "pages/invite/index",
      );
      const user = await mini.callWxMethod("getStorageSync", "mifeng.session");
      assert.equal((await call("/families", user.token)).families.length, 0);
      const invitation = await mini.currentPage();
      await poll(async () => !!(await invitation.data("familyName")));
      await invitation.callMethod("join");
      await poll(
        async () => (await mini.currentPage()).path === "pages/home/index",
      );
      const families = await call("/families", user.token);
      assert.equal(families.families.length, 1);
      assert.equal(families.families[0].id, fixture.familyId);
      assert.equal(families.canCreate, true);
    },
  );
  await test(
    "REC-01 REC-02 STAT-03",
    "八类原生记录可编辑，删除取消保留、确认才移除",
    async () => {
      await freshLogin(0);
      for (const type of [
        "formula_feed",
        "breast_feed",
        "supplement",
        "temperature",
        "stool",
        "diaper_rash",
        "care",
        "sleep",
      ]) {
        const list = await call(family + "/records?type=" + type, mom.token);
        const record = list.records.find((r) => r.note === "八类表单-" + type);
        assert.ok(record);
        let detail = await mini.reLaunch(
          "/pages/record-detail/index?id=" + record.id,
        );
        await poll(async () => !!(await detail.data("record")));
        console.log("edit begin", type, detail.path);
        await action(detail, ".primary", "编辑");
        console.log(
          "edit route",
          (await mini.currentPage()).path,
          await mini.evaluate(function () {
            return getCurrentPages().map((p) => p.route);
          }),
        );
        await poll(
          async () =>
            (await mini.currentPage()).path === "pages/record-form/index",
        );
        const form = await mini.currentPage();
        await poll(async () => (await form.data("form")).note === record.note);
        await (await form.$("textarea")).input("已编辑-" + type);
        console.log("form ready", type, await form.data("form.note"));
        await action(form, ".fixed-footer .primary", "保存记录");
        console.log(
          "save route",
          (await mini.currentPage()).path,
          await form.data("error"),
        );
        await poll(
          async () =>
            (await mini.currentPage()).path === "pages/record-detail/index",
        );
        console.log("returned to detail", type);
        await mini.screenshot({
          path: `docs/design/native/qa-edit-${type}.png`,
        });
        assert.equal(
          (await call(family + "/records/" + record.id, mom.token)).note,
          "已编辑-" + type,
        );
        detail = await mini.currentPage();
        await mini.mockWxMethod("showModal", { confirm: false, cancel: true });
        await action(detail, ".outline", "删除记录");
        console.log("cancel deletion", type);
        assert.equal(
          (await call(family + "/records/" + record.id, mom.token)).id,
          record.id,
        );
        await mini.mockWxMethod("showModal", { confirm: true, cancel: false });
        await action(detail, ".outline", "删除记录");
        console.log("confirm deletion", type);
        await poll(
          async () => (await mini.currentPage()).path === "pages/records/index",
        );
        const remaining = await call(
          family + "/records?type=" + type,
          mom.token,
        );
        assert.ok(!remaining.records.some((r) => r.id === record.id));
      }
      await mini.restoreWxMethod("showModal");
    },
  );
  await test(
    "FAM-08 REC-01",
    "另一成员新增、编辑、删除后首页在5秒内自动更新",
    async () => {
      await freshLogin(0);
      const p = await mini.switchTab("/pages/home/index");
      const created = await call(family + "/records", dad.token, "POST", {
        type: "formula_feed",
        amountMl: 111,
        occurredAt: fixture.now,
        note: "协同新增",
        intentId: crypto.randomUUID(),
      });
      await poll(
        async () =>
          (await p.data("home"))?.recent.some((r) => r.id === created.id),
        5000,
      );
      await call(family + "/records/" + created.id, dad.token, "PUT", {
        type: "formula_feed",
        amountMl: 123,
        occurredAt: fixture.now,
        note: "协同编辑",
        intentId: crypto.randomUUID(),
        version: created.version,
      });
      await poll(
        async () =>
          (await p.data("home"))?.recent.some(
            (r) => r.id === created.id && r.amountMl === 123,
          ),
        5000,
      );
      await call(family + "/records/" + created.id, dad.token, "DELETE");
      await poll(
        async () =>
          !(await p.data("home"))?.recent.some((r) => r.id === created.id),
        5000,
      );
    },
  );
  await test(
    "AUTH-01 AUTH-02",
    "查看协议不等于同意，拒绝手机号后仍留在登录页并可重试",
    async () => {
      await mini.callWxMethod("removeStorageSync", "mifeng.session");
      await mini.evaluate(function () {
        getApp().onLaunch({ query: {} });
      });
      let loginPage = await mini.reLaunch("/pages/login/index");
      await action(loginPage, ".agreement-link", "用户协议");
      await poll(
        async () => (await mini.currentPage()).path === "pages/legal/index",
      );
      if (process.env.UI_BRIDGE === "1") await visibleAction("返回登录");
      else await mini.callWxMethod("navigateBack", { delta: 1 });
      await poll(
        async () =>
          (await mini.evaluate(function () {
            return getCurrentPages().at(-1)?.route;
          })) === "pages/login/index",
      );
      loginPage = await mini.currentPage();
      console.log(
        "terms return",
        loginPage.path,
        await mini.evaluate(function () {
          return getCurrentPages().map((p) => ({
            route: p.route,
            keys: Object.keys(p.data),
          }));
        }),
      );
      assert.equal(await loginPage.data("agreed"), false);
      await mini.mockWxMethod("showActionSheet", { tapIndex: 5 });
      await loginPage.callMethod("agreement", {
        detail: { value: ["agreed"] },
      });
      await loginPage.callMethod("login");
      assert.equal((await mini.currentPage()).path, "pages/login/index");
      assert.match(await loginPage.data("error"), /已拒绝手机号授权/);
      await mini.mockWxMethod("showActionSheet", { tapIndex: 0 });
      await loginPage.callMethod("login");
      await poll(
        async () => (await mini.currentPage()).path === "pages/home/index",
      );
    },
  );
  await test(
    "REM-01 UI-02",
    "提醒配置必填错误紧贴字段并保留时间，修正后保存",
    async () => {
      await freshLogin(0);
      const p = await mini.reLaunch("/pages/mine/reminders/index");
      await poll(async () => (await p.data("items")).length > 0);
      const item = (await p.data("items"))[0];
      await p.callMethod("edit", {
        currentTarget: { dataset: { id: item.id } },
      });
      const receivers = await p.data("receivers");
      await p.callMethod("time", { detail: { value: "10:30" } });
      await p.callMethod("weekdays", { detail: { value: [] } });
      await p.callMethod("receivers", { detail: { value: [] } });
      await p.callMethod("save");
      assert.match((await p.data("fields")).weekdays, /至少选择/);
      assert.match((await p.data("fields")).receivers, /至少选择/);
      assert.equal(await p.data("time"), "10:30");
      await mini.screenshot({
        path: "docs/design/native/qa-reminder-required.png",
      });
      await p.callMethod("weekdays", { detail: { value: ["1", "2"] } });
      await p.callMethod("receivers", { detail: { value: receivers } });
      await p.callMethod("save");
      assert.equal(await p.data("editing"), "");
      const plans = await call(family + "/reminders", mom.token);
      assert.equal(plans.find((x) => x.itemId === item.id).time, "10:30");
    },
  );
  await fs.writeFile(
    process.env.UI_TESTS
      ? "docs/reports/native-tests.patch.json"
      : "docs/reports/native-tests.json",
    JSON.stringify(
      {
        started,
        finished: new Date().toISOString(),
        sourceHash: await sourceHash(),
        results,
        errors,
        system: await mini.systemInfo(),
        fixture: { ...fixture, invitation: "[local invitation redacted]" },
      },
      null,
      2,
    ),
  );
  if (results.some((r) => r.status !== "passed") || errors.length)
    process.exitCode = 1;
} finally {
  await mini.restoreWxMethod("showActionSheet");
  await mini.restoreWxMethod("showModal");
  await mini.restoreWxMethod("request");
  mini.disconnect();
}
