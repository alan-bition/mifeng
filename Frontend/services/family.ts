import type { Baby, Family } from "../typings/api";

type FamilyPayload = Family & {
  babies?: unknown;
  defaultBabyId?: unknown;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toBaby(value: unknown, family: Family): Baby | null {
  if (!isObject(value) || typeof value.name !== "string") return null;
  return {
    id: typeof value.id === "string" ? value.id : "",
    familyId: typeof value.familyId === "string" ? value.familyId : family.id,
    name: value.name,
    birthDate:
      typeof value.birthDate === "string" ? value.birthDate : family.birthDate,
    defaultFormulaMl:
      typeof value.defaultFormulaMl === "number" && value.defaultFormulaMl > 0
        ? value.defaultFormulaMl
        : family.defaultFormulaMl,
    archived: value.archived === true,
    age: typeof value.age === "string" ? value.age : family.age,
  };
}

/** Reads both the multi-baby family response and the legacy single-baby one. */
export function familyBabies(family: Family) {
  const payload = family as FamilyPayload;
  if (Array.isArray(payload.babies)) {
    return {
      babies: payload.babies
        .map((value) => toBaby(value, family))
        .filter((value): value is Baby => value !== null),
      multiBabySupported: true,
    };
  }

  const legacy = toBaby(
    {
      id:
        typeof payload.defaultBabyId === "string" ? payload.defaultBabyId : "",
      familyId: family.id,
      name: family.babyName,
      birthDate: family.birthDate,
      defaultFormulaMl: family.defaultFormulaMl,
      archived: family.archived,
      age: family.age,
    },
    family,
  );
  return {
    babies: legacy ? [legacy] : [],
    multiBabySupported: false,
  };
}
