import { state } from "../../../services/session";
import { request, familyRequest } from "../../../services/api";
import {
  style,
  errorText,
  confirm,
  go,
  data,
  invalidateFamilyCache,
  rememberFamilies,
  type Event,
} from "../../../utils/page";
import type { Family, MemberDto } from "../../../typings/api";
import { shareApp, SHARE_IMAGE } from "../../../services/share";
type Invite = {
  id: string;
  code: string;
  familyName: string;
  expiresAt: string;
  status: string;
};
Page({
  data: {
    large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    families: [] as Family[],
    family: null as Family | null,
    canCreate: false,
    members: [] as MemberDto[],
    invites: [] as Invite[],
    highlightInviteId: "",
    switchingId: "",
    owner: false,
    userId: "",
    error: "",
    uiStyle: style(),
  },
  async onShow() {
    wx.showShareMenu({ menus: ["shareAppMessage"], fail: () => undefined });
    wx.hideShareMenu({ menus: ["shareTimeline"], fail: () => undefined });
    this.setData({
      uiStyle: style(),
      large: wx.getAppBaseInfo().fontSizeSetting >= 25,
    });
    if (!state.token) {
      wx.redirectTo({ url: "/pages/login/index" });
      return;
    }
    await this.refresh();
  },
  async refresh() {
    try {
      const r = await request<{ canCreate: boolean; families: Family[] }>(
        "/families",
      );
      rememberFamilies(r);
      let family = r.families.find((f) => f.id === state.family?.id) ?? null;
      state.select(family);
      this.setData({
        ...r,
        family,
        userId: state.user?.id ?? "",
        owner: family?.ownerId === state.user?.id,
        members: [],
        invites: [],
        error: "",
      });
      if (family) {
        const [members, invites] = await Promise.all([
          familyRequest<MemberDto[]>("/members"),
          family.ownerId === state.user?.id
            ? familyRequest<Invite[]>("/invites")
            : Promise.resolve<Invite[]>([]),
        ]);
        this.setData({ members, invites });
      }
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async select(e: Event) {
    const f = this.data.families.find((f) => f.id === data(e, "id"));
    if (!f || this.data.switchingId || f.id === this.data.family?.id) return;
    state.select(f);
    invalidateFamilyCache();
    this.setData({ highlightInviteId: "", switchingId: f.id });
    try {
      await this.refresh();
      if (!this.data.error)
        wx.showToast({ title: "已切换家庭", icon: "success" });
    } finally {
      this.setData({ switchingId: "" });
    }
  },
  enter() {
    wx.switchTab({ url: "/pages/home/index" });
  },
  create() {
    go("/pages/setup/index");
  },
  async invite() {
    try {
      const created = await familyRequest<Invite>("/invites", "POST");
      this.setData({ highlightInviteId: created.id, error: "" });
      await this.refresh();
      await wx.showToast({ title: "邀请已生成", icon: "success" });
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  onShareAppMessage(e) {
    if (e.from !== "button") return shareApp();
    const event = e as unknown as {
      target?: { dataset?: { code?: string } };
      currentTarget?: { dataset?: { code?: string } };
    };
    const code = String(
      event.target?.dataset?.code ?? event.currentTarget?.dataset?.code ?? "",
    );
    if (!code) return shareApp();
    return {
      title: "邀请你一起照护宝宝",
      path: "/pages/invite/index?invite=" + encodeURIComponent(code),
      imageUrl: SHARE_IMAGE,
    };
  },
  async revoke(e: Event) {
    try {
      await familyRequest("/invites/" + data(e, "id"), "DELETE");
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async tag(e: Event) {
    const m = this.data.members.find((m) => m.id === data(e, "id"));
    if (!m) return;
    const r = await wx.showModal({
      title: "关系标签",
      editable: true,
      placeholderText: "例如：妈妈、奶奶",
      content: m.relationTag,
    });
    if (!r.confirm) return;
    try {
      await familyRequest("/members/" + m.id, "PUT", {
        relationTag: r.content ?? "",
      });
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async remove(e: Event) {
    if (
      !(await confirm(
        "移除成员",
        "成员将立即失去家庭访问资格，历史记录仍保留。",
      ))
    )
      return;
    try {
      await familyRequest("/members/" + data(e, "id"), "DELETE");
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async transfer(e: Event) {
    if (
      !(await confirm("转让所有权", "转让后，对方可以管理家庭、记录及提醒。"))
    )
      return;
    try {
      await familyRequest("/transfer", "POST", { userId: data(e, "userid") });
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async leave() {
    if (
      !(await confirm(
        "退出家庭",
        "退出后不能查看或修改家庭记录，已创建记录仍保留。",
      ))
    )
      return;
    try {
      await familyRequest("/leave", "POST");
      invalidateFamilyCache();
      state.select(null);
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
  async archive() {
    if (
      !(await confirm(
        "归档家庭",
        "归档后停止所有写入和提醒，仅你保留历史只读访问。创建资格不会恢复。",
      ))
    )
      return;
    try {
      await familyRequest("/archive", "POST");
      invalidateFamilyCache();
      await this.refresh();
    } catch (e) {
      this.setData({ error: errorText(e) });
    }
  },
});
