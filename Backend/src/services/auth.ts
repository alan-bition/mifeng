import { createHash, randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { db } from "./database";
import { fail } from "../lib/errors";
import type { Clock } from "../lib/clock";
import type { WechatAdapter } from "../wechat/adapter";
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export async function login(code: string, clock: Clock, wechat: WechatAdapter) {
  const identity = await wechat.login(code);
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("SESSION_SECRET must have at least 32 characters");
  const existing = await db.user.findUnique({
    where: { openid: identity.openid },
    select: { id: true },
  });
  const user = await db.$transaction(async (tx) => {
    const saved = await tx.user.upsert({
      where: { openid: identity.openid },
      // WeChat's code exchange does not provide a stable profile nickname. Keep
      // the user's chosen display name after the first login.
      update: {},
      create: {
        openid: identity.openid,
        nickname: "",
      },
    });
    if (
      !saved.nicknameCustomized &&
      (!saved.nickname.trim() || saved.nickname === "微信用户")
    )
      return tx.user.update({
        where: { id: saved.id },
        data: { nickname: `勤劳蜜蜂${saved.nicknameNumber}` },
      });
    return saved;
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
    user: userView(user),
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

export function userView(user: User) {
  return {
    id: user.id,
    nickname: user.nickname,
    nicknameCustomized: user.nicknameCustomized,
    capabilities: { nicknameEdit: true },
  };
}
export async function updateNickname(
  user: User,
  nickname: string,
  wechat: WechatAdapter,
) {
  // A failed, rejected or timed-out check must never write a new display name.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      wechat.checkNickname(user.openid, nickname),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("nickname review timeout")),
          8000,
        );
      }),
    ]);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "NICKNAME_REJECTED"
    )
      throw error;
    fail(
      503,
      "NICKNAME_REVIEW_UNAVAILABLE",
      "昵称审核暂时不可用，请重试，原昵称未改变",
    );
  } finally {
    clearTimeout(timeout);
  }
  return userView(
    await db.user.update({
      where: { id: user.id },
      data: { nickname, nicknameCustomized: true },
    }),
  );
}
