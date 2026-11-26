import { spawn } from "node:child_process";

const args = process.argv.slice(2)
  .filter((arg) => arg !== "--strictPort")
  .map((arg) => arg === "--host" ? "--hostname" : arg);
if (!args.some((arg) => arg === "--hostname" || arg.startsWith("--hostname="))) {
  args.push("--hostname", "0.0.0.0");
}
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", ...args], { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => { process.exitCode = code ?? 1; });
