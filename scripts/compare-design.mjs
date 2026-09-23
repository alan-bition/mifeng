import sharp from "sharp";
import fs from "node:fs/promises";
const folder = "docs/design/qa/comparisons";
await fs.mkdir(folder, { recursive: true });
for (const [name, native] of [
  ["login", "login"],
  ["home", "home"],
  ["stool", "stool"],
]) {
  const source = `docs/design/qa/reference/${name}.png`;
  const file = `docs/design/native/matrix/375/1-${native}.png`;
  const meta = await sharp(file).metadata();
  const resized = await sharp(file).resize({ width: 375 }).png().toBuffer();
  const left = await sharp(source)
    .extract({ left: 0, top: 80, width: 375, height: 700 })
    .png()
    .toBuffer();
  const right = await sharp(resized)
    .extract({ left: 0, top: 68, width: 375, height: 700 })
    .png()
    .toBuffer();
  await sharp({
    create: { width: 770, height: 700, channels: 4, background: "#fff" },
  })
    .composite([
      { input: left, left: 0, top: 0 },
      { input: right, left: 395, top: 0 },
    ])
    .png()
    .toFile(`${folder}/${name}-final.png`);
  const top = name === "login" ? 130 : name === "home" ? 60 : 100;
  const focusA = await sharp(left)
    .extract({ left: 16, top, width: 343, height: 300 })
    .resize({ width: 514 })
    .png()
    .toBuffer();
  const focusB = await sharp(right)
    .extract({ left: 16, top, width: 343, height: 300 })
    .resize({ width: 514 })
    .png()
    .toBuffer();
  await sharp({
    create: { width: 1048, height: 450, channels: 4, background: "#fff" },
  })
    .composite([
      { input: focusA, left: 0, top: 0 },
      { input: focusB, left: 534, top: 0 },
    ])
    .png()
    .toFile(`${folder}/${name}-focus.png`);
  console.log({
    name,
    sourcePixels: [375, 852],
    nativePixels: [meta.width, meta.height],
    nativeLogical: [375, 852],
    normalization:
      "375px wide; crop source nav80px, native nav68px; compare next700px",
  });
}
