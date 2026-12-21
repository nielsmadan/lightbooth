import { access, readFile } from "node:fs/promises";

const catalog = JSON.parse(await readFile("design/catalog.json", "utf8"));
const index = JSON.parse(await readFile("lib/storybook/index.json", "utf8"));
for (const surface of catalog.surfaces) {
  for (const source of surface.sources) await access(source);
  for (const story of surface.stories) {
    if (!index.entries[story]) throw new Error(`Missing story ${story}`);
  }
}
const covered = new Set(catalog.surfaces.flatMap((surface) => surface.stories));
for (const [id, entry] of Object.entries(index.entries)) {
  if (entry.type === "story" && !covered.has(id)) throw new Error(`Uncatalogued story ${id}`);
}
console.log("Catalog sources and story IDs resolve.");
