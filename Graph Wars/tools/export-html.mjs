import { copyFile } from "node:fs/promises";

await copyFile(new URL("../dist/index.html", import.meta.url), new URL("../dist/Graph-Wars.html", import.meta.url));
console.log("Standalone game HTML written to dist/Graph-Wars.html");
