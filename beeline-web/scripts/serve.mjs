import { spawn } from "node:child_process";

const port = process.env.PORT || "3000";
const children = [
  spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", port], { stdio: "inherit" }),
  spawn(process.execPath, ["scripts/monitor.ts"], { stdio: "inherit" }),
];

function stop(code) {
  process.exitCode ??= code;
  for (const child of children) child.kill();
}
for (const child of children) {
  child.once("error", error => { console.error(error.message); stop(1); });
  child.once("exit", () => stop(1));
}
process.once("SIGTERM", () => stop(0));
process.once("SIGINT", () => stop(0));
