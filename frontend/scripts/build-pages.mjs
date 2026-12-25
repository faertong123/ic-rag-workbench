import { cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const frontendDir = resolve(__dirname, "..");
const rootDir = resolve(frontendDir, "..");
const kbDir = join(rootDir, "data", "knowledge_base");
const evalPath = join(rootDir, "data", "eval_questions.json");
const outDir = join(frontendDir, "dist-pages");

function run(cmd, args, envExtra = {}) {
  const result = spawnSync(cmd, args, {
    cwd: frontendDir,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...envExtra },
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("npx", ["tsc", "--noEmit"]);
run("npx", ["vite", "build"], {
  VITE_STATIC_MODE: "1",
  VITE_BASE_PATH: "/ic-rag-workbench/",
  VITE_OUT_DIR: "dist-pages",
});

const ALLOWED_EXTS = new Set([".md", ".txt"]);
const docs = readdirSync(kbDir)
  .filter((name) => ALLOWED_EXTS.has(extname(name).toLowerCase()))
  .sort((a, b) => a.localeCompare(b))
  .map((filename) => {
    const fullPath = join(kbDir, filename);
    return {
      filename,
      content: readFileSync(fullPath, "utf-8"),
      size_bytes: statSync(fullPath).size,
    };
  });

const evalQuestions = JSON.parse(readFileSync(evalPath, "utf-8"));

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "static-kb.json"),
  JSON.stringify({ docs, evalQuestions }),
  "utf-8"
);
cpSync(join(outDir, "index.html"), join(outDir, "404.html"));
writeFileSync(join(outDir, ".nojekyll"), "", "utf-8");

console.log(
  `Built static Pages bundle with ${docs.length} docs and ${evalQuestions.length} eval questions -> ${outDir}`
);
