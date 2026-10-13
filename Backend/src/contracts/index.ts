import { z } from "zod";
import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
extendZodWithOpenApi(z);
export const RecordType = z.enum([
  "formula_feed",
  "breast_feed",
  "supplement",
  "temperature",
  "stool",
  "diaper_rash",
  "care",
  "sleep",
]);
export const TimerType = z.enum(["breast_feed", "sleep"]);
export const Mode = z.enum(["formula_only", "formula_plus_breast"]);
export const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    "日期无效",
  );
export const Id = z.string().uuid();
export const Empty = z.object({}).strict();
export const ErrorResponse = z.object({
  code: z.string(),
  message: z.string(),
  details: z.record(z.array(z.string())).optional(),
});
export const LoginRequest = z
  .object({
    code: z.string().min(1),
    agreed: z.literal(true),
  })
  .strict();
export const NicknameInput = z
  .object({
    nickname: z
      .string()
      .refine(
        (v) => !/[\u0000-\u001f\u007f-\u009f]/u.test(v),
        "昵称不能包含换行或控制字符",
      )
      .transform((v) => v.trim())
      .refine(
        (v) => Array.from(v).length >= 1 && Array.from(v).length <= 32,
        "昵称需为1–32个字符",
      ),
    nicknameConsent: z.literal(true),
  })
  .strict();
export const UserResponse = z.object({
  id: Id,
  nickname: z.string(),
  nicknameCustomized: z.boolean().optional(),
  capabilities: z.object({ nicknameEdit: z.boolean() }).optional(),
});
export const LoginResponse = z.object({
  isNewUser: z.boolean(),
  token: z.string(),
  user: UserResponse,
  expiresAt: z.string(),
});
export const FamilyInput = z
  .object({
    name: z.string().trim().min(1).max(30),
    babyName: z.string().trim().min(1).max(20),
    birthDate: Day,
    defaultFormulaMl: z.number().int().positive().max(2000),
  })
  .strict();
export const CreateFamily = FamilyInput.extend({ intentId: Id });
export const BabyInput = z
  .object({
    name: z.string().trim().min(1).max(20),
    birthDate: Day,
    defaultFormulaMl: z.number().int().positive().max(2000),
  })
  .strict();
export const CreateBaby = BabyInput.extend({ intentId: Id });
export const UpdateBaby = BabyInput.extend({ archived: z.boolean() });
export const BabyView = BabyInput.extend({
  id: Id,
  familyId: Id,
  archived: z.boolean(),
  age: z.string(),
}).strip();
export const FamilyView = FamilyInput.extend({
  id: Id,
  ownerId: Id,
  creatorId: Id,
  archived: z.boolean(),
  age: z.string(),
  mode: Mode,
  defaultBabyId: Id.optional(),
  babies: z.array(BabyView).default([]),
}).strip();
export const Capabilities = z.object({
  recordDateRange: z.boolean(),
  reminderDelete: z.boolean(),
  recordSubmissionLookup: z.boolean().optional(),
  monthlyStats: z.boolean().optional(),
  stoolStats: z.boolean().optional(),
});
export const FamiliesResponse = z.object({
  capabilities: Capabilities.optional(),
  canCreate: z.boolean(),
  families: z.array(FamilyView),
});
export const MemberView = z.object({
  id: Id,
  userId: Id,
  nickname: z.string(),
  relationTag: z.string(),
  owner: z.boolean(),
  subscribed: z.boolean(),
});
export const MemberInput = z
  .object({ relationTag: z.string().trim().max(20) })
  .strict();
export const TransferInput = z.object({ userId: Id }).strict();
export const PreferenceInput = z.object({ mode: Mode }).strict();
export const ItemInput = z
  .object({
    babyId: Id.optional(),
    category: z.enum(["supplement", "care"]),
    name: z.string().trim().min(1).max(30),
  })
  .strict();
export const ItemView = ItemInput.extend({
  id: Id,
  preset: z.boolean(),
}).strip();
export const RecordInput = z
  .object({
    babyId: Id.optional(),
    type: RecordType,
    occurredAt: z.string().datetime({ offset: true }),
    startAt: z.string().datetime({ offset: true }).optional(),
    endAt: z.string().datetime({ offset: true }).optional(),
    amountMl: z.number().int().positive().max(2000).optional(),
    temperatureC: z.number().min(25).max(45).optional(),
    stoolAmount: z.enum(["多", "一般", "少"]).optional(),
    rashState: z.enum(["有", "无", "未标记"]).optional(),
    itemId: Id.optional(),
    note: z.string().max(200).default(""),
    intentId: Id,
    version: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((v, c) => {
    const required = (k: keyof typeof v, msg: string) => {
      if (v[k] === undefined)
        c.addIssue({ code: "custom", path: [k], message: msg });
    };
    if (v.type === "formula_feed") required("amountMl", "请填写有效奶量");
    if (v.type === "temperature") required("temperatureC", "请填写有效体温");
    if (v.type === "stool") required("stoolAmount", "请选择大便量");
    if (v.type === "diaper_rash" && !["有", "无"].includes(v.rashState ?? ""))
      c.addIssue({
        code: "custom",
        path: ["rashState"],
        message: "请选择有或无",
      });
    if (["supplement", "care"].includes(v.type))
      required("itemId", "请选择项目");
    if (["breast_feed", "sleep"].includes(v.type)) {
      required("startAt", "请选择开始时间");
      required("endAt", "请选择结束时间");
      if (v.startAt && v.endAt && Date.parse(v.endAt) < Date.parse(v.startAt))
        c.addIssue({
          code: "custom",
          path: ["endAt"],
          message: "结束时间不得早于开始时间",
        });
    }
  });
export type RecordBody = z.infer<typeof RecordInput>;
export const RecordView = z.object({
  id: Id,
  type: RecordType,
  occurredAt: z.string(),
  startAt: z.string().nullable(),
  endAt: z.string().nullable(),
  amountMl: z.number().nullable(),
  temperatureC: z.number().nullable(),
  stoolAmount: z.string().nullable(),
  rashState: z.string().nullable(),
  itemId: Id.nullable(),
  itemName: z.string(),
  note: z.string(),
  createdBy: Id,
  lastModifiedBy: Id,
  creator: z.string(),
  modifier: z.string(),
  canEdit: z.boolean(),
  version: z.number(),
  summary: z.string(),
});
export const RecordSubmission = z.discriminatedUnion("status", [
  z.object({ status: z.literal("missing") }),
  z.object({ status: z.literal("saved"), record: RecordView }),
  z.object({ status: z.literal("deleted") }),
]);
export type RecordSubmissionDto = z.infer<typeof RecordSubmission>;
export const RecordsQuery = z.object({
  startDate: Day.optional(),
  endDate: Day.optional(),
  date: Day.optional(),
  type: RecordType.optional(),
  babyId: Id.optional(),
  cursor: Id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const RecordsResponse = z.object({
  records: z.array(RecordView),
  nextCursor: Id.nullable(),
});
export const TimerInput = z
  .object({ type: TimerType, babyId: Id.optional() })
  .strict();
export const TimerAction = z
  .object({ version: z.number().int().positive() })
  .strict();
export const TimerView = z.object({
  id: Id,
  type: TimerType,
  startedBy: Id,
  startedAt: z.string(),
  initiator: z.string(),
  currentOperator: z.string(),
  version: z.number(),
  canCancel: z.boolean(),
  elapsedSeconds: z.number(),
});
export const Ok = z.object({ ok: z.literal(true) });
export const PlanInput = z
  .object({
    enabled: z.boolean(),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    receivers: z.array(Id).min(1),
  })
  .strict();
export const PlanView = PlanInput.extend({
  itemId: Id,
  name: z.string(),
  category: z.string(),
}).strip();
export const TodoView = z.object({
  itemId: Id,
  name: z.string(),
  category: z.string(),
  time: z.string(),
  date: Day,
  state: z.enum(["pending", "recorded", "manual"]),
  manual: z.boolean(),
  recordId: Id.nullable(),
});
export const CheckInput = z
  .object({ date: Day, completed: z.boolean() })
  .strict();
export const SubscribeInput = z.object({ subscribed: z.boolean() }).strict();
export const StatsQuery = z.object({
  date: Day,
  period: z.enum(["day", "week", "month"]).default("day"),
  babyId: Id.optional(),
});
export const BabyQuery = z.object({ babyId: Id.optional() });
export const StatDay = z.object({
  date: Day,
  formulaMl: z.number(),
  formulaCount: z.number(),
  breastCount: z.number(),
  breastMinutes: z.number(),
});
export const FormulaRecord = z.object({
  id: Id,
  occurredAt: z.string(),
  amountMl: z.number().int().positive(),
});
export const StoolStats = z.object({
  asOf: Day,
  elapsedDays: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  recordedDays: z.number().int().nonnegative(),
  amounts: z.object({
    large: z.number().int().nonnegative(),
    normal: z.number().int().nonnegative(),
    small: z.number().int().nonnegative(),
    unspecified: z.number().int().nonnegative(),
  }),
  days: z.array(z.object({ date: Day, count: z.number().int().nonnegative() })),
});
export const StatsResponse = z.object({
  stool: StoolStats.optional(),
  start: Day,
  end: Day,
  asOf: Day.optional(),
  mode: Mode,
  baby: BabyView,
  days: z.array(StatDay),
  total: StatDay,
  formulaRecords: z.array(FormulaRecord),
});
export const InsightQuery = z.object({
  endDate: Day,
  window: z.coerce
    .number()
    .int()
    .refine((v) => v === 7 || v === 30, "只支持 7 或 30 天"),
  babyId: Id.optional(),
});
export const InsightDay = z.object({
  date: Day,
  formulaMl: z.number(),
  formulaCount: z.number(),
  breastCount: z.number(),
  breastMinutes: z.number(),
});
export const InsightResponse = z.object({
  baby: BabyView,
  start: Day,
  end: Day,
  window: z.number(),
  activeDays: z.number(),
  feedingEvents: z.number(),
  totals: z.object({
    formulaMl: z.number(),
    formulaCount: z.number(),
    breastCount: z.number(),
    breastMinutes: z.number(),
  }),
  daily: z.array(InsightDay),
  rhythm: z.object({
    averageIntervalMinutes: z.number().nullable(),
    medianFormulaMl: z.number().nullable(),
    periods: z.array(z.object({ period: z.string(), count: z.number() })),
  }),
  comparison: z.object({
    previousFormulaMl: z.number(),
    previousFormulaCount: z.number(),
    formulaMlDeltaPercent: z.number().nullable(),
    formulaCountDeltaPercent: z.number().nullable(),
  }),
  summary: z.string().nullable(),
});
export const InviteView = z.object({
  id: Id,
  code: z.string(),
  familyName: z.string(),
  expiresAt: z.string(),
  status: z.string(),
});
export const HomeView = z.object({
  family: FamilyView,
  baby: BabyView,
  timers: z.array(TimerView),
  todos: z.array(TodoView),
  recent: z.array(RecordView),
  today: Day,
});
export type Family = z.infer<typeof FamilyView>;
export type Baby = z.infer<typeof BabyView>;
export type RecordDto = z.infer<typeof RecordView>;
export type TimerDto = z.infer<typeof TimerView>;
export type TodoDto = z.infer<typeof TodoView>;
export type HomeDto = z.infer<typeof HomeView>;
export type MemberDto = z.infer<typeof MemberView>;
export type ItemDto = z.infer<typeof ItemView>;
export type PlanDto = z.infer<typeof PlanView>;
export type StatsDto = z.infer<typeof StatsResponse>;
export type InsightDto = z.infer<typeof InsightResponse>;
export type Endpoint = {
  method: "get" | "post" | "put" | "delete" | "patch";
  path: string;
  body?: z.ZodTypeAny;
  query?: z.AnyZodObject;
  response: z.ZodTypeAny;
  public?: boolean;
};
export const endpoints = {
  login: {
    method: "post",
    path: "/auth/login",
    body: LoginRequest,
    response: LoginResponse,
    public: true,
  },
  me: { method: "get", path: "/auth/me", response: UserResponse },
  updateMe: {
    method: "patch",
    path: "/auth/me",
    body: NicknameInput,
    response: UserResponse,
  },
  updateMeWechat: {
    method: "post",
    path: "/auth/me",
    body: NicknameInput,
    response: UserResponse,
  },
  logout: { method: "post", path: "/auth/logout", response: Ok },
  families: { method: "get", path: "/families", response: FamiliesResponse },
  createFamily: {
    method: "post",
    path: "/families",
    body: CreateFamily,
    response: FamilyView,
  },
  babies: {
    method: "get",
    path: "/families/:familyId/babies",
    response: z.array(BabyView),
  },
  createBaby: {
    method: "post",
    path: "/families/:familyId/babies",
    body: CreateBaby,
    response: BabyView,
  },
  updateBaby: {
    method: "put",
    path: "/families/:familyId/babies/:babyId",
    body: UpdateBaby,
    response: BabyView,
  },
  archiveBaby: {
    method: "post",
    path: "/families/:familyId/babies/:babyId/archive",
    response: BabyView,
  },
  family: { method: "get", path: "/families/:familyId", response: FamilyView },
  updateFamily: {
    method: "put",
    path: "/families/:familyId",
    body: FamilyInput,
    response: FamilyView,
  },
  home: {
    method: "get",
    path: "/families/:familyId/home",
    query: BabyQuery,
    response: HomeView,
  },
  members: {
    method: "get",
    path: "/families/:familyId/members",
    response: z.array(MemberView),
  },
  memberTag: {
    method: "put",
    path: "/families/:familyId/members/:memberId",
    body: MemberInput,
    response: Ok,
  },
  removeMember: {
    method: "delete",
    path: "/families/:familyId/members/:memberId",
    response: Ok,
  },
  leave: { method: "post", path: "/families/:familyId/leave", response: Ok },
  transfer: {
    method: "post",
    path: "/families/:familyId/transfer",
    body: TransferInput,
    response: Ok,
  },
  archive: {
    method: "post",
    path: "/families/:familyId/archive",
    response: Ok,
  },
  invites: {
    method: "get",
    path: "/families/:familyId/invites",
    response: z.array(InviteView),
  },
  createInvite: {
    method: "post",
    path: "/families/:familyId/invites",
    response: InviteView,
  },
  revokeInvite: {
    method: "delete",
    path: "/families/:familyId/invites/:inviteId",
    response: Ok,
  },
  invite: { method: "get", path: "/invites/:code", response: InviteView },
  join: { method: "post", path: "/invites/:code/join", response: FamilyView },
  records: {
    method: "get",
    path: "/families/:familyId/records",
    query: RecordsQuery,
    response: RecordsResponse,
  },
  recordSubmission: {
    method: "get",
    path: "/families/:familyId/record-submissions/:intentId",
    query: BabyQuery,
    response: RecordSubmission,
  },
  record: {
    method: "get",
    path: "/families/:familyId/records/:recordId",
    response: RecordView,
  },
  createRecord: {
    method: "post",
    path: "/families/:familyId/records",
    body: RecordInput,
    response: RecordView,
  },
  updateRecord: {
    method: "put",
    path: "/families/:familyId/records/:recordId",
    body: RecordInput,
    response: RecordView,
  },
  deleteRecord: {
    method: "delete",
    path: "/families/:familyId/records/:recordId",
    response: Ok,
  },
  timers: {
    method: "get",
    path: "/families/:familyId/timers",
    query: BabyQuery,
    response: z.array(TimerView),
  },
  startTimer: {
    method: "post",
    path: "/families/:familyId/timers",
    body: TimerInput,
    response: TimerView,
  },
  finishTimer: {
    method: "post",
    path: "/families/:familyId/timers/:timerId/finish",
    body: TimerAction,
    response: RecordView,
  },
  cancelTimer: {
    method: "post",
    path: "/families/:familyId/timers/:timerId/cancel",
    body: TimerAction,
    response: Ok,
  },
  items: {
    method: "get",
    path: "/families/:familyId/items",
    query: BabyQuery,
    response: z.array(ItemView),
  },
  createItem: {
    method: "post",
    path: "/families/:familyId/items",
    body: ItemInput,
    response: ItemView,
  },
  plans: {
    method: "get",
    path: "/families/:familyId/reminders",
    query: BabyQuery,
    response: z.array(PlanView),
  },
  savePlan: {
    method: "put",
    path: "/families/:familyId/reminders/:itemId",
    body: PlanInput,
    response: PlanView,
  },
  deletePlan: {
    method: "delete",
    path: "/families/:familyId/reminders/:itemId",
    response: Ok,
  },
  todos: {
    method: "get",
    path: "/families/:familyId/todos",
    query: BabyQuery,
    response: z.array(TodoView),
  },
  check: {
    method: "put",
    path: "/families/:familyId/todos/:itemId",
    body: CheckInput,
    response: Ok,
  },
  subscribe: {
    method: "put",
    path: "/families/:familyId/subscription",
    body: SubscribeInput,
    response: Ok,
  },
  preference: {
    method: "put",
    path: "/families/:familyId/preference",
    body: PreferenceInput,
    response: PreferenceInput,
  },
  stats: {
    method: "get",
    path: "/families/:familyId/stats",
    query: StatsQuery,
    response: StatsResponse,
  },
  insights: {
    method: "get",
    path: "/families/:familyId/insights",
    query: InsightQuery,
    response: InsightResponse,
  },
} satisfies Record<string, Endpoint>;
