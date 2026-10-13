export interface Clock {
  now(): Date;
}
export const clock: Clock = { now: () => new Date() };
export class FixedClock implements Clock {
  constructor(public value: string) {}
  now() {
    return new Date(this.value);
  }
}
export const day = (d: Date) =>
  new Date(d.getTime() + 8 * 3600000).toISOString().slice(0, 10);
export const startOfDay = (date: string) => new Date(`${date}T00:00:00+08:00`);
export const addDays = (date: string, n: number) =>
  day(new Date(startOfDay(date).getTime() + n * 86400000));
export const weekday = (date: string) =>
  new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
export function monthEnd(date: string) {
  const end = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return end.toISOString().slice(0, 10);
}
export const localTime = (d: Date) =>
  new Date(d.getTime() + 8 * 3600000).toISOString().slice(11, 16);
export function age(birth: string, today: string) {
  const [y, m, d] = birth.split("-").map(Number) as [number, number, number];
  const [ty, tm] = today.split("-").map(Number) as [number, number, number];
  let months = (ty - y) * 12 + tm - m;
  const anniversary = (n: number) => {
    const end = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, end)))
      .toISOString()
      .slice(0, 10);
  };
  if (today < anniversary(months)) months--;
  if (months < 1)
    return `${Math.max(0, Math.floor((startOfDay(today).getTime() - startOfDay(birth).getTime()) / 86400000))} 天`;
  const days = Math.floor(
    (startOfDay(today).getTime() - startOfDay(anniversary(months)).getTime()) /
      86400000,
  );
  return `${months} 个月${days ? ` ${days} 天` : ""}`;
}
