import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(
  await readFile(path.join(root, "design-system/mifeng/tokens.json"), "utf8"),
);
const all = new Set(
  Object.values(data)
    .filter((v) => typeof v === "object")
    .flatMap((v) => Object.keys(v)),
);
const lines = [
  "/* Generated from design-system/mifeng/tokens.json. */",
  ":root {",
];
for (const layer of ["primitive", "semantic", "component"]) {
  lines.push(`  /* ${layer} */`);
  for (const [key, value] of Object.entries(data[layer])) {
    const reference = /^\{([^}]+)\}$/.exec(value);
    if (reference && !all.has(reference[1]))
      throw new Error(`Unknown token: ${value}`);
    lines.push(`  --${key}: ${reference ? `var(--${reference[1]})` : value};`);
  }
}
lines.push(
  '  --font-family: -apple-system, "PingFang SC", "HarmonyOS Sans", "MiSans", sans-serif;',
  "  --font-factor: 1;",
  "}",
  "",
);
await mkdir(path.join(root, "docs/design/preview"), { recursive: true });
await writeFile(
  path.join(root, "docs/design/preview/tokens.css"),
  lines.join("\n"),
);
await mkdir(path.join(root, "Frontend/tokens"), { recursive: true });
await writeFile(
  path.join(root, "Frontend/tokens/theme.wxss"),
  lines.join("\n").replace(":root {", "page {"),
);
await writeFile(
  path.join(root, "Frontend/tokens/colors.ts"),
  `// Generated from design-system/mifeng/tokens.json.\nexport const colors = ${JSON.stringify({ primary: data.primitive["green-600"], text: data.primitive.ink, secondary: data.primitive["sage-700"] }, null, 2)} as const;\n`,
);
console.log("Design tokens generated.");
