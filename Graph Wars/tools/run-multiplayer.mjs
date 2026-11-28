import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children = [];
let shuttingDown = false;

function launch(label, entry, args) {
  const child = spawn(process.execPath, [path.join(root, entry), ...args], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  children.push({ label, child });
  child.once("error", (error) => {
    console.error(`${label} failed to start: ${error.message}`);
    shutdown(1);
  });
  child.once("exit", (code, signal) => {
    if (!shuttingDown) {
      console.error(`${label} stopped${signal ? ` (${signal})` : ` (exit ${code})`}.`);
      shutdown(code || 1);
    }
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) if (child.exitCode === null) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 250).unref();
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("Starting the local matchmaking Worker and website. Keep this terminal open.");
console.log("Open http://localhost:5173 in two tabs to test multiplayer; press Ctrl+C to stop both servers.");
launch("Worker", "node_modules/wrangler/bin/wrangler.js", ["dev", "--ip", "0.0.0.0"]);
launch("Website", "node_modules/vite/bin/vite.js", ["--host", "0.0.0.0", "--port", "5173", "--strictPort"]);
