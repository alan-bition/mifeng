import { Router } from "express";
import * as C from "../contracts";
import { CareService } from "../services/care";
import {
  authenticate,
  login,
  logout,
  userView,
  updateNickname,
} from "../services/auth";
import type { Clock } from "../lib/clock";
import type { WechatAdapter } from "../wechat/adapter";
export function routes(clock: Clock, wechat: WechatAdapter) {
  const router = Router();
  const s = new CareService(clock);
  for (const [name, e] of Object.entries(C.endpoints) as [
    keyof typeof C.endpoints,
    C.Endpoint,
  ][]) {
    router[e.method](e.path, async (req, res) => {
      const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
      const user = e.public ? null : await authenticate(token, clock);
      const u = user?.id ?? "";
      const p = (k: string) => {
        const v = String(req.params[k] ?? "");
        return k.endsWith("Id") && v ? C.Id.parse(v) : v;
      };
      const f = p("familyId");
      const b: unknown = e.body ? e.body.parse(req.body) : {};
      const q: unknown = e.query ? e.query.parse(req.query) : {};
      let result: unknown;
      switch (name) {
        case "login": {
          const x = C.LoginRequest.parse(b);
          result = await login(x.code, clock, wechat);
          break;
        }
        case "me":
          result = userView(user!);
          break;
        case "updateMe":
        case "updateMeWechat":
          result = await updateNickname(
            user!,
            C.NicknameInput.parse(b).nickname,
            wechat,
          );
          break;
        case "logout":
          result = await logout(token);
          break;
        case "families":
          result = await s.families(u);
          break;
        case "createFamily":
          result = await s.createFamily(u, C.CreateFamily.parse(b));
          break;
        case "babies":
          result = await s.babies(u, f);
          break;
        case "createBaby":
          result = await s.createBaby(u, f, C.CreateBaby.parse(b));
          break;
        case "updateBaby":
          result = await s.updateBaby(u, f, p("babyId"), C.UpdateBaby.parse(b));
          break;
        case "archiveBaby":
          result = await s.archiveBaby(u, f, p("babyId"));
          break;
        case "family":
          result = await s.family(u, f);
          break;
        case "updateFamily":
          result = await s.updateFamily(u, f, C.FamilyInput.parse(b));
          break;
        case "home":
          result = await s.home(u, f, C.BabyQuery.parse(q).babyId);
          break;
        case "members":
          result = await s.members(u, f);
          break;
        case "memberTag":
          result = await s.memberAction(
            u,
            f,
            p("memberId"),
            "tag",
            C.MemberInput.parse(b).relationTag,
          );
          break;
        case "removeMember":
          result = await s.memberAction(u, f, p("memberId"), "remove");
          break;
        case "leave":
          result = await s.leave(u, f);
          break;
        case "transfer":
          result = await s.transfer(u, f, C.TransferInput.parse(b).userId);
          break;
        case "archive":
          result = await s.archive(u, f);
          break;
        case "invites":
          result = await s.invites(u, f);
          break;
        case "createInvite":
          result = await s.createInvite(u, f);
          break;
        case "revokeInvite":
          result = await s.revokeInvite(u, f, p("inviteId"));
          break;
        case "invite":
          result = await s.invite(p("code"));
          break;
        case "join":
          result = await s.join(u, p("code"));
          break;
        case "records":
          result = await s.records(u, f, C.RecordsQuery.parse(q));
          break;
        case "recordSubmission":
          result = await s.recordSubmission(
            u,
            f,
            p("intentId"),
            C.BabyQuery.parse(q).babyId,
          );
          break;
        case "record":
          result = await s.record(u, f, p("recordId"));
          break;
        case "createRecord":
          result = await s.saveRecord(u, f, C.RecordInput.parse(b));
          break;
        case "updateRecord":
          result = await s.saveRecord(
            u,
            f,
            C.RecordInput.parse(b),
            p("recordId"),
          );
          break;
        case "deleteRecord":
          result = await s.deleteRecord(u, f, p("recordId"));
          break;
        case "timers":
          result = await s.timers(u, f, C.BabyQuery.parse(q).babyId);
          break;
        case "startTimer":
          {
            const input = C.TimerInput.parse(b);
            result = await s.startTimer(u, f, input.type, input.babyId);
          }
          break;
        case "finishTimer":
          result = await s.finishTimer(
            u,
            f,
            p("timerId"),
            C.TimerAction.parse(b).version,
          );
          break;
        case "cancelTimer":
          result = await s.finishTimer(
            u,
            f,
            p("timerId"),
            C.TimerAction.parse(b).version,
            true,
          );
          break;
        case "items":
          result = await s.items(u, f, C.BabyQuery.parse(q).babyId);
          break;
        case "createItem":
          result = await s.createItem(u, f, C.ItemInput.parse(b));
          break;
        case "plans":
          result = await s.plans(u, f, C.BabyQuery.parse(q).babyId);
          break;
        case "savePlan":
          result = await s.savePlan(u, f, p("itemId"), C.PlanInput.parse(b));
          break;
        case "deletePlan":
          result = await s.deletePlan(u, f, p("itemId"));
          break;
        case "todos":
          result = await s.todos(u, f, C.BabyQuery.parse(q).babyId);
          break;
        case "check":
          result = await s.check(u, f, p("itemId"), C.CheckInput.parse(b));
          break;
        case "subscribe":
          result = await s.subscribe(
            u,
            f,
            C.SubscribeInput.parse(b).subscribed,
          );
          break;
        case "preference":
          result = await s.preference(u, f, C.PreferenceInput.parse(b).mode);
          break;
        case "stats":
          result = await s.stats(u, f, C.StatsQuery.parse(q));
          break;
        case "insights":
          result = await s.insights(u, f, C.InsightQuery.parse(q));
          break;
      }
      const parsed = e.response.safeParse(result);
      if (!parsed.success) throw new Error("Response contract mismatch");
      res.json(parsed.data);
    });
  }
  return router;
}
