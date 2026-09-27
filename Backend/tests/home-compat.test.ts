import { describe, expect, it } from "vitest";
import { normalizeHomeResponse } from "../../Frontend/services/home";
import type { Baby } from "../../Frontend/typings/api";

const family = {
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
};

describe("首页响应兼容", () => {
  it("兼容旧接口缺少 baby 和 babies 的响应", () => {
    const home = normalizeHomeResponse({
      family,
      timers: [],
      todos: [],
      recent: [],
      today: "2026-09-27",
    });

    expect(home.baby).toMatchObject({
      id: "",
      familyId: "family-1",
      name: "小蜜蜂",
      defaultFormulaMl: 120,
      archived: false,
      age: "1个月",
    });
    expect(home.family.babies).toEqual([]);
  });

  it("保留新接口的多宝宝数据并使用服务端选中的宝宝", () => {
    const babies = [
      {
        id: "baby-a",
        familyId: "family-1",
        name: "姐姐",
        birthDate: "2025-01-01",
        defaultFormulaMl: 150,
        archived: false,
        age: "1岁",
      },
      {
        id: "baby-b",
        familyId: "family-1",
        name: "弟弟",
        birthDate: "2026-08-01",
        defaultFormulaMl: 120,
        archived: false,
        age: "1个月",
      },
    ];
    const currentBaby = babies[1] as Baby;
    const home = normalizeHomeResponse(
      {
        family: { ...family, babies },
        baby: babies[0],
        timers: [],
        todos: [],
        recent: [],
        today: "2026-09-27",
      },
      currentBaby,
    );

    expect(home.baby.id).toBe("baby-a");
    expect(home.family.babies.map((baby) => baby.id)).toEqual([
      "baby-a",
      "baby-b",
    ]);
  });
});
