import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const only = process.argv[2];

async function buildServer() {
  await build({
    entryPoints: [join(root, "src/server/main.ts")],
    outfile: join(root, "lib/server.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    define: { __LIGHTBOOTH_VERSION__: JSON.stringify(version) },
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
    logLevel: "warning",
  });
}

function buildWeb() {
  execFileSync(join(root, "node_modules/.bin/vite"), ["build"], { cwd: root, stdio: "inherit" });
}

function pack() {
  const name = `lightbooth-${version}`;
  const stage = join(root, "dist", name);
  mkdirSync(join(stage, "lib"), { recursive: true });
  mkdirSync(join(stage, "bin"), { recursive: true });
  mkdirSync(join(stage, "deploy"), { recursive: true });
  cpSync(join(root, "bin/lightbooth"), join(stage, "bin/lightbooth"));
  chmodSync(join(stage, "bin/lightbooth"), 0o755);
  cpSync(join(root, "lib/server.mjs"), join(stage, "lib/server.mjs"));
  cpSync(join(root, "lib/web"), join(stage, "lib/web"), { recursive: true });
  cpSync(
    join(root, "deploy/lightbooth.plist.example"),
    join(stage, "deploy/lightbooth.plist.example"),
  );
  for (const file of ["config.example.toml", "LICENSE", "README.md", "CHANGELOG.md"]) {
    cpSync(join(root, file), join(stage, file));
  }
  execFileSync("tar", ["-czf", `${name}.tar.gz`, name], {
    cwd: join(root, "dist"),
    env: { ...process.env, COPYFILE_DISABLE: "1" },
    stdio: "inherit",
  });
  rmSync(stage, { recursive: true });
}

if (only === "server") {
  await buildServer();
} else {
  rmSync(join(root, "dist"), { recursive: true, force: true });
  rmSync(join(root, "lib"), { recursive: true, force: true });
  buildWeb();
  await buildServer();
  pack();
}
