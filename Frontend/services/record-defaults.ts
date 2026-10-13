import { API_BASE } from "./config";
import { state } from "./session";

export function milkStep(value: number) {
  return Math.min(500, Math.max(30, Math.round(value / 10) * 10));
}

export function standardMilk(value: number) {
  return (
    Number.isInteger(value) && value >= 30 && value <= 500 && value % 10 === 0
  );
}

export function milkMemoryKey() {
  if (!state.user?.id || !state.family?.id) return "";
  return `mifeng.record-milk.${encodeURIComponent(API_BASE)}.${state.user.id}.${state.family.id}.${state.baby?.id ?? "default"}`;
}

export function defaultMilk(key: string) {
  try {
    const saved = key && wx.getStorageSync(key);
    if (saved?.version === 1 && standardMilk(saved.amountMl))
      return { amount: saved.amountMl as number, remembered: true };
  } catch {
    // A local preference must never prevent opening or saving a record.
  }
  const configured =
    state.baby?.defaultFormulaMl ?? state.family?.defaultFormulaMl ?? 120;
  return {
    amount: milkStep(
      Number.isFinite(configured) && configured > 0 ? configured : 120,
    ),
    remembered: false,
  };
}

export function rememberMilk(key: string, amount: number | null | undefined) {
  if (
    !key ||
    amount == null ||
    !Number.isInteger(amount) ||
    amount < 1 ||
    amount > 2000
  )
    return;
  try {
    wx.setStorageSync(key, { version: 1, amountMl: milkStep(amount) });
  } catch {
    // The server save has already succeeded; preference failure is non-fatal.
  }
}
