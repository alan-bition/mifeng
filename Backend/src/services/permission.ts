import type { Tx } from "./database";
import { fail } from "../lib/errors";
export async function access(
  tx: Tx,
  userId: string,
  familyId: string,
  write = false,
  owner = false,
) {
  const family = await tx.family.findUnique({ where: { id: familyId } });
  const member = await tx.member.findUnique({
    where: { familyId_userId: { familyId, userId } },
  });
  if (
    !family ||
    !member ||
    member.status !== "active" ||
    (family.archivedAt && family.ownerId !== userId)
  )
    fail(403, "FAM_ACCESS", "家庭访问资格已变化，请重新选择家庭");
  if (write && family.archivedAt)
    fail(403, "FAM_ARCHIVED", "已归档家庭仅可查看");
  if (owner && family.ownerId !== userId)
    fail(403, "FAM_OWNER", "仅家庭所有者可以操作");
  return { family, member };
}
