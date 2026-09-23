import fs from "node:fs/promises";
import sharp from "sharp";
const source = "docs/design/preview/assets/tabler";
await fs.mkdir("Frontend/assets/icons", { recursive: true });
await fs.mkdir("Frontend/assets/tabs", { recursive: true });
const icons = [
  "baby-bottle",
  "heart-handshake",
  "diaper",
  "moon-stars",
  "thermometer",
  "pill",
  "bath",
  "dots",
  "notebook",
  "chevron-right",
  "arrows-exchange",
  "calendar",
  "home",
  "chart-bar",
  "user-circle",
];
for (const icon of icons) {
  await sharp(`${source}/${icon}-green.svg`, { density: 216 })
    .resize(72, 72)
    .png()
    .toFile(`Frontend/assets/icons/${icon}.png`);
}
for (const icon of ["home", "notebook", "chart-bar", "user-circle"])
  for (const [suffix, color] of [
    ["", "muted"],
    ["-selected", "green"],
  ])
    await sharp(`${source}/${icon}-${color}.svg`, { density: 216 })
      .resize(81, 81)
      .png()
      .toFile(`Frontend/assets/tabs/${icon}${suffix}.png`);
await fs.copyFile(
  `${source}/LICENSE.txt`,
  "Frontend/assets/TABLER-LICENSE.txt",
);
await fs.writeFile(
  "Frontend/assets/manifest.json",
  JSON.stringify(
    {
      source: "@tabler/icons@3.47.0",
      license: "MIT",
      conversion:
        "Official outline paths rasterized at 3x for WeChat image/native tabBar compatibility; source SVG retained in docs/design/preview/assets/tabler.",
      icons,
      variants: [
        "check-white",
        "clock-amber",
        "circle-check-muted",
        "chevron-down-muted",
        "baby-bottle-white",
        "arrow-right-white",
        "info-circle-muted",
        "alert-circle-danger",
        "calendar-muted",
        "chevron-right-muted",
      ],
      brand: {
        source: "用户提供 小程序头像.png",
        use: "登录与品牌展示",
        modified: false,
      },
    },
    null,
    2,
  ),
);

await sharp(`${source}/check-white.svg`, { density: 216 })
  .resize(48, 48)
  .png()
  .toFile("Frontend/assets/icons/check-white.png");

for (const [icon, color, size] of [
  ["clock", "amber", 48],
  ["circle-check", "muted", 48],
  ["chevron-down", "muted", 48],
  ["baby-bottle", "white", 72],
  ["arrow-right", "white", 60],
  ["info-circle", "muted", 48],
  ["alert-circle", "danger", 48],
  ["calendar", "muted", 72],
  ["chevron-right", "muted", 48],
])
  await sharp(`${source}/${icon}-${color}.svg`, { density: 216 })
    .resize(size, size)
    .png()
    .toFile(`Frontend/assets/icons/${icon}-${color}.png`);
