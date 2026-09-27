import fs from "node:fs/promises";
import sharp from "sharp";
import { createHash } from "node:crypto";

// Static brand artwork: never capture a page containing personal information.
const bee = (await fs.readFile("Frontend/assets/bee.png")).toString("base64");
await fs.mkdir("Frontend/assets/share", { recursive: true });
const assets = [];
for (const [name, width, height] of [
  ["friends", 1000, 800],
  ["timeline", 800, 800],
]) {
  const center = width / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="bg" x2="0.6" y2="1"><stop stop-color="#E1F0E3"/><stop offset="1" stop-color="#F6F7F5"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>
    <circle cx="${width - 30}" cy="100" r="200" fill="#FFFFFF" opacity=".36"/>
    <circle cx="20" cy="750" r="220" fill="#E4F1E8"/>
    <rect x="48" y="48" width="${width - 96}" height="704" rx="32" fill="#FFFFFF" opacity=".7"/>
    <image href="data:image/png;base64,${bee}" x="${center - 100}" y="102" width="200" height="200"/>
    <g font-family="PingFang SC, sans-serif" text-anchor="middle">
      <text x="${center}" y="393" font-size="60" font-weight="500" fill="#2E6849">蜜蜂智囊团</text>
      <text x="${center}" y="467" font-size="34" fill="#263229">随手记清楚，随时查得到</text>
      <text x="${center}" y="529" font-size="28" fill="#5F6F64">和家人一起，记下宝宝的每一天</text>
      <rect x="${center - 230}" y="597" width="460" height="68" rx="34" fill="#E4F1E8"/>
      <text x="${center}" y="641" font-size="28" fill="#2E6849">喂养 · 睡眠 · 日常护理</text>
    </g>
  </svg>`;
  await sharp(Buffer.from(svg))
    .png({
      palette: true,
      quality: 80,
      compressionLevel: 9,
      effort: 10,
    })
    .toFile(`Frontend/assets/share/${name}.png`);
  assets.push({
    file: `${name}.png`,
    width,
    height,
    usage: name === "friends" ? "朋友分享及家庭邀请卡片封面" : "朋友圈分享封面",
    sha256: createHash("sha256")
      .update(await fs.readFile(`Frontend/assets/share/${name}.png`))
      .digest("hex"),
  });
}
await fs.writeFile(
  "Frontend/assets/share/manifest.json",
  JSON.stringify(
    {
      source: "现有 assets/bee.png 彩色蜜蜂与代码绘制的暖绿背景、文案",
      authorization: "沿用用户提供品牌素材的项目使用授权；蜜蜂图案未重绘。",
      generator: "scripts/build-share-assets.mjs",
      containsUserData: false,
      assets,
    },
    null,
    2,
  ) + "\n",
);
