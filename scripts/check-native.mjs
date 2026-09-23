import net from "node:net";
const url = new URL(process.env.MINIPROGRAM_WS ?? "ws://127.0.0.1:9420");
await new Promise((resolve, reject) => {
  const socket = net.connect(Number(url.port), url.hostname);
  socket.setTimeout(3000);
  socket.once("connect", () => {
    socket.end();
    resolve();
  });
  socket.once("error", () =>
    reject(new Error("微信开发者工具自动化端口不可用")),
  );
  socket.once("timeout", () => {
    socket.destroy();
    reject(new Error("微信开发者工具自动化连接超时"));
  });
});
console.log("原生自动化端口可达；实际协议与页面验证在下一阶段执行。");
