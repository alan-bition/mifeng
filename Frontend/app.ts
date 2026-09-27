import { state } from "./services/session";
import { realtime } from "./services/realtime";
import { entry } from "./services/entry";
App({
  sessionReady: false,
  onLaunch(options) {
    entry.enter(options.scene);
    this.sessionReady = false;
    if (entry.singlePage) return;
    state.restore();
    this.sessionReady = true;
    if (options.query.share === "app") state.setInvite("");
    else if (options.query.invite) state.setInvite(options.query.invite);
  },
  onShow(options) {
    entry.enter(options.scene);
    if (entry.singlePage) {
      this.sessionReady = false;
      realtime.stop();
      return;
    }
    if (!this.sessionReady) {
      state.restore();
      this.sessionReady = true;
    }
    if (options.query.share === "app") state.setInvite("");
    else if (options.query.invite) {
      state.setInvite(options.query.invite);
      wx.navigateTo({ url: "/pages/invite/index" });
    }
    realtime.start();
  },
  onHide() {
    realtime.stop();
  },
});
