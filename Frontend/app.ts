import { state } from "./services/session";
import { realtime } from "./services/realtime";
App({
  onLaunch(options) {
    state.restore();
    if (options.query.invite) state.setInvite(options.query.invite);
  },
  onShow(options) {
    if (options.query.invite) {
      state.setInvite(options.query.invite);
      wx.navigateTo({ url: "/pages/invite/index" });
    }
    realtime.start();
  },
  onHide() {
    realtime.stop();
  },
});
