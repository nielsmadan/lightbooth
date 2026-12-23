import type { Preview } from "@storybook/react-vite";
import "../src/web/styles.css";
import "../src/web/ui/tokens.css";
import { applyTheme, readTheme } from "../src/web/ui/theme";
import "../src/web/ui/ui.css";

applyTheme(readTheme());

const preview: Preview = { parameters: { layout: "fullscreen" } };
export default preview;

const original = Date.prototype.toLocaleString;
Date.prototype.toLocaleString = function (
  _locales?: Intl.LocalesArgument,
  options?: Intl.DateTimeFormatOptions,
) {
  return original.call(this, "en-US", { ...options, timeZone: "UTC" });
};
