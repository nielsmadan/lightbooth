import pkg from "../../package.json";

declare const __LIGHTBOOTH_VERSION__: string | undefined;

export const VERSION: string =
  typeof __LIGHTBOOTH_VERSION__ === "string" ? __LIGHTBOOTH_VERSION__ : pkg.version;
