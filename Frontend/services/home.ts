import type { Baby, HomeDto } from "../typings/api";

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function babyFrom(value: unknown, familyId: string, fallbackAge = "") {
  if (!isObject(value) || typeof value.name !== "string") return null;
  const birthDate = typeof value.birthDate === "string" ? value.birthDate : "";
  const defaultFormulaMl =
    typeof value.defaultFormulaMl === "number" && value.defaultFormulaMl > 0
      ? value.defaultFormulaMl
      : 120;
  const baby: Baby = {
    id: typeof value.id === "string" ? value.id : "",
    familyId: typeof value.familyId === "string" ? value.familyId : familyId,
    name: value.name,
    birthDate,
    defaultFormulaMl,
    archived: value.archived === true,
    age: typeof value.age === "string" ? value.age : fallbackAge,
  };
  return baby;
}

/**
 * Converts current and legacy home responses into the shape expected by the
 * native page. Older API deployments do not include `home.baby` or
 * `family.babies`; the fallback is display-only and does not alter session
 * state or add a synthetic babyId to requests.
 */
export function normalizeHomeResponse(
  raw: unknown,
  currentBaby?: Baby | null,
): HomeDto {
  if (!isObject(raw) || !isObject(raw.family))
    throw new Error("家庭数据格式已更新，请点击重试");

  const familySource = raw.family;
  const familyId = typeof familySource.id === "string" ? familySource.id : "";
  const babies = asArray<unknown>(familySource.babies)
    .map((value) => babyFrom(value, familyId, ""))
    .filter((value): value is Baby => value !== null);
  const family = {
    ...familySource,
    babies,
  } as HomeDto["family"];

  const responseBaby = babyFrom(raw.baby, familyId, family.age ?? "");
  const selectedBaby =
    responseBaby ??
    babies.find((baby) => baby.id === currentBaby?.id) ??
    (currentBaby && currentBaby.familyId === familyId ? currentBaby : null) ??
    babies.find((baby) => !baby.archived) ??
    babies[0] ??
    babyFrom(
      {
        id:
          typeof familySource.defaultBabyId === "string"
            ? familySource.defaultBabyId
            : "",
        familyId,
        name: familySource.babyName,
        birthDate: familySource.birthDate,
        defaultFormulaMl: familySource.defaultFormulaMl,
        archived: familySource.archived === true,
        age: familySource.age,
      },
      familyId,
      typeof familySource.age === "string" ? familySource.age : "",
    );

  if (!selectedBaby) throw new Error("暂未找到宝宝档案，请点击重试");

  return {
    ...raw,
    family,
    baby: selectedBaby,
    timers: asArray<HomeDto["timers"][number]>(raw.timers),
    todos: asArray<HomeDto["todos"][number]>(raw.todos),
    recent: asArray<HomeDto["recent"][number]>(raw.recent),
    today: typeof raw.today === "string" ? raw.today : "",
  } as HomeDto;
}
