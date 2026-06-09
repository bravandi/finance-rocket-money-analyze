import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(root, "dist");
const publicDist = join(dist, "server", "public");

await rm(dist, { force: true, recursive: true });
await mkdir(publicDist, { recursive: true });
await mkdir(join(dist, ".openai"), { recursive: true });

await copyFile(join(root, "src", "index.html"), join(publicDist, "index.html"));
await copyFile(join(root, "src", "styles.css"), join(publicDist, "styles.css"));
await copyFile(join(root, "src", "app.js"), join(publicDist, "app.js"));
await copyFile(
  join(root, "public", "transactions.csv"),
  join(publicDist, "transactions.csv")
);
await copyFile(
  join(root, "public", "screenshot.jpeg"),
  join(publicDist, "screenshot.jpeg")
);
await copyFile(join(root, "worker", "index.js"), join(dist, "server", "index.js"));
await copyFile(
  join(root, ".openai", "hosting.json"),
  join(dist, ".openai", "hosting.json")
);

await writeFile(
  join(publicDist, "favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#1b7775"/><path d="M14 42h36v6H14zM18 34h6v8h-6zM29 22h6v20h-6zM40 28h6v14h-6z" fill="#fff"/></svg>\n`
);

console.log("Built dist/server/index.js and static assets.");
