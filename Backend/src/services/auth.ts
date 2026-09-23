import { createHash, createHmac, randomBytes } from "node:crypto";
import { db } from "./database";
import { fail } from "../lib/errors";
import type { Clock } from "../lib/clock";
import type { WechatAdapter } from "../wechat/adapter";
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export async function login(
  code: string,
  phoneCode: string,
  clock: Clock,
  wechat: WechatAdapter,
) {
  const identity = await wechat.login(code, phoneCode);
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("SESSION_SECRET must have at least 32 characters");
  const existing = await db.user.findUnique({
    where: { openid: identity.openid },
    select: { id: true },
  });
  const user = await db.user.upsert({
    where: { openid: identity.openid },
    // WeChat's code exchange does not provide a stable profile nickname. Keep
    // the user's chosen display name after the first login.
    update: {},
    create: {
      openid: identity.openid,
      nickname: identity.nickname,
      phoneDigest: createHmac("sha256", secret)
        .update(identity.phone)
        .digest("hex"),
    },
  });
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(clock.now().getTime() + 7 * 86400000);
  await db.session.create({
    data: { userId: user.id, tokenHash: hash(token), expiresAt },
  });
  return {
    isNewUser: !existing,
    token,
    expiresAt: expiresAt.toISOString(),
    user: { id: user.id, nickname: user.nickname },
  };
}
export async function authenticate(token: string, clock: Clock) {
  const session = await db.session.findUnique({
    where: { tokenHash: hash(token) },
    include: { user: true },
  });
  if (!session || session.revoked || session.expiresAt <= clock.now())
    fail(401, "AUTH_EXPIRED", "登录已失效，请重新授权");
  return session.user;
}
export async function logout(token: string) {
  await db.session.updateMany({
    where: { tokenHash: hash(token) },
    data: { revoked: true },
  });
  return { ok: true };
}
