// Explicit local external-capability adapter; real business requests always use api.ts.
export const WECHAT_MODE = "local";
export async function localAuthorization() {
  const { tapIndex } = await wx.showActionSheet({
    itemList: [
      "本地模拟：妈妈",
      "本地模拟：爸爸",
      "本地模拟：奶奶",
      "本地模拟：姑姑",
      "本地模拟：新照护者",
      "模拟拒绝授权",
    ],
  });
  if (tapIndex === 5) throw new Error("已拒绝手机号授权，可重新授权");
  return {
    code: `local:${["mom", "dad", "grandma", "aunt", "new"][tapIndex]}`,
    phoneCode: "local-phone",
    agreed: true,
  };
}
export async function subscribe() {
  const r = await wx.showModal({
    title: "本地订阅消息模拟",
    content: "允许模拟接收提醒？本期不会发送真实微信消息。",
    confirmText: "允许模拟",
  });
  return r.confirm;
}
