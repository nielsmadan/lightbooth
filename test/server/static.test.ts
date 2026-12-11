import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, describe, expect, test } from "vitest";
import { staticFiles, staticPath } from "../../src/server/static";

const root = mkdtempSync(join(tmpdir(), "lightbooth-static-"));
const webRoot = join(root, "web");
mkdirSync(join(webRoot, "assets"), { recursive: true });
mkdirSync(join(root, "web-evil"));
writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>example</title>");
writeFileSync(join(webRoot, "assets", "app.js"), "export {};");
writeFileSync(join(webRoot, "assets", "font.bin"), "example");
writeFileSync(join(webRoot, "assets", "inside.txt"), "inside");
writeFileSync(join(root, "package.json"), '{"name":"example-secret"}');
writeFileSync(join(root, "web-evil", "secret.txt"), "example-secret");
symlinkSync(join(root, "package.json"), join(webRoot, "assets", "outside.json"));
symlinkSync(join(root, "web-evil", "secret.txt"), join(webRoot, "assets", "sibling.txt"));
symlinkSync(join(webRoot, "assets", "inside.txt"), join(webRoot, "linked.txt"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function serve(dir: string | null) {
  const app = new Hono();
  app.get("*", staticFiles(dir));
  return (path: string) => app.request(path);
}

async function expectNotFound(res: Response): Promise<void> {
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "not found" });
}

describe("staticFiles", () => {
  const get = serve(webRoot);

  test("/ serves index.html without long caching", async () => {
    const res = await get("/");
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(await res.text()).toContain("<title>example</title>");
  });

  test("hashed assets carry their content type and are cached for good", async () => {
    const res = await get("/assets/app.js");
    expect(res.headers.get("content-type")).toMatch(/^text\/javascript/);
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
  });

  test("an unknown extension is application/octet-stream", async () => {
    const res = await get("/assets/font.bin");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
  });

  test("a symlink that stays inside webRoot is served", async () => {
    expect(await (await get("/linked.txt")).text()).toBe("inside");
  });

  test("without a webRoot every path is 404", async () => {
    await expectNotFound(await serve(null)("/"));
  });

  test("a directory is 404", async () => {
    await expectNotFound(await get("/assets"));
  });

  test("a missing file is 404", async () => {
    await expectNotFound(await get("/assets/missing.js"));
  });

  test("a symlink to a file outside webRoot is refused", async () => {
    await expectNotFound(await get("/assets/outside.json"));
  });

  test("a symlink into a sibling directory sharing webRoot's prefix is refused", async () => {
    await expectNotFound(await get("/assets/sibling.txt"));
  });

  test.each([
    "/assets/..%2f..%2fpackage.json",
    "/..%2fpackage.json",
    "/assets/..%5c..%5cpackage.json",
    "/assets/%2e%2e%2f%2e%2e%2fpackage.json",
    "/index.html%00.png",
  ])("%s does not escape webRoot", async (path) => {
    await expectNotFound(await get(path));
  });
});

describe("staticPath", () => {
  test("maps / to index.html and other paths under webRoot", () => {
    expect(staticPath(webRoot, "/")).toBe(join(webRoot, "index.html"));
    expect(staticPath(webRoot, "/assets/app.js")).toBe(join(webRoot, "assets", "app.js"));
  });

  test("a plain .. segment is refused before resolving", () => {
    expect(staticPath(webRoot, "/../web-evil/secret.txt")).toBeNull();
  });

  test("an invalid percent-encoding is refused", () => {
    expect(staticPath(webRoot, "/%E0%A4%A")).toBeNull();
  });
});
