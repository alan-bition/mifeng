import automator from "miniprogram-automator";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { sourceHash } from "./source-hash.mjs";
const mini = await automator.connect({ wsEndpoint: "ws://127.0.0.1:9420" });
// DevTools may acknowledge systemInfo before its first rebuilt page is ready.
try {
  await mini.reLaunch("/pages/login/index");
} catch (error) {
  if (!String(error).includes("timeout waiting for automator response"))
    throw error;
  console.log("DevTools 编译后首次路由未就绪，重新绑定登录页");
  await mini.reLaunch("/pages/login/index");
}
const fixture = JSON.parse(
  await fs.readFile("docs/reports/ui-fixture.json", "utf8"),
);
let system;
for (let i = 0; i < 50; i++) {
  try {
    system = await mini.systemInfo();
    if (system.windowWidth) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}
if (!system) throw new Error("原生编译尚未就绪");
const width = system.windowWidth;
assert.ok([320, 375, 430].includes(width), `需要320/375/430设备，当前${width}`);
const root = `docs/design/native/matrix/${width}`;
await fs.mkdir(root, { recursive: true });
const cases = [],
  exceptions = [];
mini.on("exception", (e) => exceptions.push(String(e.message ?? e)));
async function poll(fn) {
  for (let i = 0; i < 60; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("等待页面内容超时");
}
async function login(role) {
  const response = await fetch("http://127.0.0.1:4319/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: `local:${role}`,
      phoneCode: "local-phone",
      agreed: true,
    }),
  });
  assert.equal(response.status, 200);
  return response.json();
}
const mom = await login("mom"),
  guest = await login("guest");
async function session(user) {
  if (user)
    await mini.callWxMethod("setStorageSync", "mifeng.session", {
      token: user.token,
      user: user.user,
    });
  else await mini.callWxMethod("removeStorageSync", "mifeng.session");
  await mini.evaluate(function () {
    getApp().onLaunch({ query: {} });
  });
}
async function capture(name, route, font, prepare, ready) {
  if (cases.length >= Number(process.env.LAYOUT_LIMIT ?? 1000)) return;
  if (
    process.env.LAYOUT_ONLY &&
    !process.env.LAYOUT_ONLY.split(",").includes(name)
  )
    return;
  const item = {
    name,
    route,
    width,
    font,
    status: "passed",
    screenshot: `${root}/${font}-${name}.png`,
    findings: [],
  };
  try {
    const marker = `${name}-${font}-${Date.now()}`;
    await mini.callWxMethod("reLaunch", {
      url: route + (route.includes("?") ? "&" : "?") + "qaCapture=" + marker,
    });
    let p;
    await poll(async () => {
      p = await mini.currentPage();
      return p?.query?.qaCapture === marker;
    });
    await p.waitFor(".page");
    if (ready) await poll(() => ready(p));
    await p.setData({ uiStyle: `--font-factor:${font};`, large: font >= 1.6 });
    if (prepare) await prepare(p);
    if (ready) await poll(() => ready(p));
    // Actual WXML geometry, including custom-component descendants.
    await poll(async () => {
      item.geometry = await mini.evaluate(function () {
        return new Promise((resolve) => {
          const pages = getCurrentPages();
          const query = wx.createSelectorQuery().in(pages[pages.length - 1]);
          query
            .selectAll(
              ".page, .page >>> .row, .page >>> .card, .page >>> .primary, .page >>> .outline, .page >>> .text-button, .page >>> .secondary, .page >>> .input, .page >>> .field, .page >>> .note, .page >>> .grid, .page >>> .segment, .page >>> .choice-group, .page >>> .list-button, .page >>> .quick",
            )
            .fields({
              rect: true,
              size: true,
              computedStyle: ["font-size", "min-height", "position"],
            });
          query.selectAll(".page >>> .touch-target").fields({
            rect: true,
            size: true,
            dataset: true,
            computedStyle: ["font-size"],
          });
          query.exec(resolve);
        });
      });
      return (item.geometry?.[0]?.length ?? 0) > 0;
    });
    item.pageSize = await p.size();
    item.controls = item.geometry?.[1] ?? [];
    if (!item.controls.length && !["legal"].includes(name))
      item.findings.push("没有取得主要操作的边界，触控验证未执行");
    for (const [index, control] of item.controls.entries()) {
      if (control.width > 0 && (control.width < 43.5 || control.height < 43.5))
        item.findings.push(
          `操作${index}触控不足44px: ${control.width}×${control.height}`,
        );
      if (control.left < -0.5 || control.right > width + 0.5)
        item.findings.push(`操作${index}横向越界`);
    }
    const nodes = item.geometry?.[0] ?? [];
    if (Math.abs(parseFloat(nodes[0]?.["font-size"] ?? "0") - 15 * font) > 0.1)
      item.findings.push("字体放大没有作用于原生页面");
    if (!nodes.length) item.findings.push("原生元素测量未返回，不能确认布局");
    for (const node of nodes)
      if (node.width > 0 && (node.left < -0.5 || node.right > width + 0.5))
        item.findings.push(
          `内容横向越界: left=${node.left},right=${node.right}`,
        );
    if (name === "login") {
      const brand = await p.$(".description"),
        action = await p.$(".login-actions"),
        button = await p.$(".login-actions .primary"),
        agreement = await p.$(".agreement");
      const bo = await brand.offset(),
        bs = await brand.size(),
        ao = await action.offset(),
        co = await button.offset(),
        cs = await button.size(),
        go = await agreement.offset();
      item.loginGaps = {
        brandToAction: Number(ao.top) - Number(bo.top) - Number(bs.height),
        buttonToAgreement: Number(go.top) - Number(co.top) - Number(cs.height),
      };
      assert.ok(Math.abs(item.loginGaps.brandToAction - 32) < 1);
      assert.ok(Math.abs(item.loginGaps.buttonToAgreement - 12) < 1);
    }
    await mini.screenshot({ path: item.screenshot });
    // Scroll to the actual bottom; fixed controls must remain reachable.
    await mini.pageScrollTo(10000);
    item.scrollTop = await p.scrollTop();
    if (Number(item.scrollTop) > 0)
      await mini.screenshot({ path: `${root}/${font}-${name}-bottom.png` });
    if (item.findings.length) item.status = "failed";
  } catch (e) {
    item.status = "failed";
    item.findings.push(String(e));
  }
  cases.push(item);
  await fs.writeFile(
    `docs/reports/layout-${width}.progress.json`,
    JSON.stringify({ width, cases, exceptions }, null, 2),
  );
  console.log(
    `${width}/${font} ${name}: ${item.status}${item.findings.length ? " " + item.findings.slice(0, 2).join("; ") : ""}`,
  );
}
try {
  for (const font of [1, 1.3, 1.6]) {
    if (cases.length >= Number(process.env.LAYOUT_LIMIT ?? 1000)) break;
    await session(null);
    await capture("login", "/pages/login/index", font);
    await capture("login-error", "/pages/login/index", font, (p) =>
      p.callMethod("login"),
    );
    await capture("legal", "/pages/legal/index?type=privacy", font);
    await session(guest);
    await capture("setup", "/pages/setup/index", font);
    await capture("setup-error", "/pages/setup/index", font, async (p) => {
      await p.setData({ birthDate: "", amount: "0" });
      await p.callMethod("save");
    });
    await capture(
      "no-family",
      "/pages/mine/family/index",
      font,
      undefined,
      async (p) => (await p.data("userId")) === guest.user.id,
    );
    await session(mom);
    await mini.reLaunch("/pages/login/index");
    await poll(
      async () => (await mini.currentPage()).path === "pages/home/index",
    );
    await capture(
      "home",
      "/pages/home/index",
      font,
      undefined,
      async (p) => !!(await p.data("home")),
    );
    await capture(
      "home-completed",
      "/pages/home/index",
      font,
      (p) => p.callMethod("toggle"),
      async (p) => !!(await p.data("home")),
    );
    await capture(
      "records",
      "/pages/records/index",
      font,
      undefined,
      async (p) => !(await p.data("loading")),
    );
    await capture(
      "history",
      "/pages/records/index",
      font,
      (p) => p.callMethod("tabChange", { detail: { value: "history" } }),
      async (p) => !(await p.data("loading")),
    );
    await capture("history-empty", "/pages/records/index", font, async (p) => {
      await p.callMethod("tabChange", { detail: { value: "history" } });
      await p.callMethod("dateChange", { detail: { value: "2020-01-01" } });
      await poll(async () => !(await p.data("loading")));
    });
    for (const type of [
      "formula_feed",
      "breast_feed",
      "stool",
      "diaper_rash",
      "temperature",
      "supplement",
      "care",
      "sleep",
    ]) {
      await capture(
        type,
        "/pages/record-form/index?type=" + type,
        font,
        async (p) => {
          await p.setData({ "form.date": fixture.date, "form.time": "10:02" });
        },
        async (p) =>
          (await p.data("type")) === type &&
          (await p.data("items")).length >=
            (["supplement", "care"].includes(type) ? 1 : 0),
      );
      if (["breast_feed", "sleep"].includes(type))
        await capture(
          type + "-manual",
          "/pages/record-form/index?type=" + type,
          font,
          (p) => p.callMethod("manual"),
          async (p) => (await p.data("type")) === type,
        );
    }
    await capture(
      "stool-error",
      "/pages/record-form/index?type=stool",
      font,
      async (p) => {
        await p.setData({ "form.stoolAmount": "" });
        await p.callMethod("save");
      },
      async (p) => (await p.data("type")) === "stool",
    );
    const history = await (
      await fetch(
        `http://127.0.0.1:4319/api/families/${fixture.familyId}/records`,
        { headers: { Authorization: `Bearer ${mom.token}` } },
      )
    ).json();
    await capture(
      "detail",
      "/pages/record-detail/index?id=" + history.records[0].id,
      font,
      undefined,
      async (p) => !!(await p.data("record")),
    );
    await capture("stats", "/pages/stats/index", font, async (p) => {
      await p.callMethod("date", { detail: { value: fixture.date } });
      await poll(async () => !!(await p.data("stats")));
    });
    await capture(
      "mine",
      "/pages/mine/index",
      font,
      undefined,
      async (p) => !!(await p.data("reminderSummary")),
    );
    for (const name of ["family", "baby", "preferences", "reminders"])
      await capture(
        name,
        `/pages/mine/${name}/index`,
        font,
        undefined,
        async (p) => {
          if (name === "family") return (await p.data("members")).length >= 3;
          if (name === "baby") return !!(await p.data("birthDate"));
          if (name === "reminders") return (await p.data("items")).length >= 4;
          return !(await p.data("error"));
        },
      );
    await capture(
      "reminder-edit",
      "/pages/mine/reminders/index",
      font,
      async (p) => {
        await poll(async () => (await p.data("items")).length > 0);
        const item = (await p.data("items"))[0];
        await p.callMethod("edit", {
          currentTarget: { dataset: { id: item.id } },
        });
      },
    );
    await capture(
      "invite",
      "/pages/invite/index?invite=" + fixture.invitation,
      font,
      undefined,
      async (p) => !!(await p.data("familyName")),
    );
    const endPage = await mini.currentPage();
    if (endPage.path === "pages/invite/index") {
      await endPage.callMethod("back");
      await mini.reLaunch("/pages/mine/family/index");
    }
  }
} finally {
  await fs.writeFile(
    `docs/reports/layout-${width}${process.env.LAYOUT_ONLY ? ".patch" : process.env.LAYOUT_LIMIT ? ".probe" : ""}.json`,
    JSON.stringify(
      {
        sourceHash: await sourceHash(),
        finished: new Date().toISOString(),
        system,
        fontInjection:
          "用page.setData注入正式uiStyle/large显示状态；测量真实WXML/WXSS字号（非微信系统设置变更）",
        cases,
        exceptions,
      },
      null,
      2,
    ),
  );
  mini.disconnect();
}
if (cases.some((c) => c.status !== "passed") || exceptions.length)
  process.exitCode = 1;
