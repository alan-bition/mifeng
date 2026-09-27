import { describe, expect, it } from "vitest";
import { familyBabies } from "../../Frontend/services/family";
import type { Family } from "../../Frontend/typings/api";

const base = {
  id: "family-1",
  name: "小家庭",
  babyName: "小蜜蜂",
  birthDate: "2026-08-01",
  defaultFormulaMl: 120,
  ownerId: "user-1",
  creatorId: "user-1",
  archived: false,
  age: "1个月",
  mode: "formula_only",
} as Family;

describe("宝宝档案接口兼容", () => {
  it("旧版家庭响应没有 babies 时仍显示默认宝宝", () => {
    const result = familyBabies(base);
    expect(result.multiBabySupported).toBe(false);
    expect(result.babies[0]).toMatchObject({
      name: "小蜜蜂",
      familyId: "family-1",
      defaultFormulaMl: 120,
    });
  });

  it("新版家庭响应直接使用多宝宝列表", () => {
    const result = familyBabies({
      ...base,
      babies: [
        {
          id: "baby-1",
          familyId: "family-1",
          name: "姐姐",
          birthDate: "2025-01-01",
          defaultFormulaMl: 150,
          archived: false,
          age: "1岁",
        },
      ],
    });
    expect(result.multiBabySupported).toBe(true);
    expect(result.babies.map((baby) => baby.name)).toEqual(["姐姐"]);
  });
});
