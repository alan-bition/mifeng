import ts from "typescript";
import fs from "node:fs/promises";
import path from "node:path";
async function walk(dir) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p);
    else if (p.endsWith(".ts") && !p.endsWith(".d.ts")) {
      const s = await fs.readFile(p, "utf8");
      await fs.writeFile(
        p.slice(0, -3) + ".js",
        ts.transpileModule(s, {
          compilerOptions: {
            target: ts.ScriptTarget.ES2020,
            module: ts.ModuleKind.CommonJS,
          },
        }).outputText,
      );
    }
  }
}
await walk("Frontend");
