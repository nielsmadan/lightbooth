import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./ui/tokens.css";
import "./ui/ui.css";
import { applyTheme, readTheme } from "./ui/theme";

applyTheme(readTheme());
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
