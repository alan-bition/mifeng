// App lifecycle updates this before pages load or return to the foreground.
let singlePage = false;

export const entry = {
  get singlePage() {
    return singlePage;
  },
  enter(scene: number) {
    singlePage = scene === 1154;
  },
};
