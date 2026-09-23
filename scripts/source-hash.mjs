import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
export async function sourceHash() {
  const hash = crypto.createHash("sha256");
  async function walk(dir) {
    for (const e of (await fs.readdir(dir, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (
        /\.(ts|json|wxml|wxss|prisma|sql)$/.test(p) &&
        !p.endsWith("services/config.ts") &&
        !p.includes("project.private")
      ) {
        hash.update(p);
        hash.update(await fs.readFile(p));
      }
    }
  }
  await walk("Frontend");
  await walk("Backend");
  return hash.digest("hex");
}
