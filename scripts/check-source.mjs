import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
const app = JSON.parse(await fs.readFile("Frontend/app.json", "utf8"));
assert.equal(app.tabBar.list.length, 4);
for (const p of app.pages)
  for (const ext of ["ts", "wxml", "wxss", "json"])
    await fs.access(`Frontend/${p}.${ext}`);
async function files(dir) {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(p)));
    else out.push(p);
  }
  return out;
}
for (const p of [
  ...(await files("Frontend")),
  ...(await files("Backend/src")),
]) {
  if (p.endsWith(".ts")) {
    const s = await fs.readFile(p, "utf8");
    assert.ok(!/(:\s*any\b|as\s+any\b|<any>)/.test(s), `Explicit any: ${p}`);
    if (p.startsWith("Frontend/") && !p.startsWith("Frontend/services/"))
      assert.ok(!/wx\.request\(/.test(s), `Unwrapped network: ${p}`);
  }
}
for (const p of await files("Frontend"))
  if (p.endsWith(".wxml")) {
    const s = await fs.readFile(p, "utf8");
    for (const m of s.matchAll(/src="(\/assets\/[^"{}]+)"/g))
      await fs.access("Frontend" + m[1]);
  }
console.log("路由、四项原生导航、素材和源码边界检查通过。");
