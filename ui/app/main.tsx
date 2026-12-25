// Entry point for the account site: chat, graph, sources and settings.
import "@fontsource-variable/inter/index.css";
import "katex/dist/katex.min.css";
import "./app.css";
import "./chat.css";
import "./graph.css";
import "./pages.css";
import { createRoot } from "react-dom/client";
import { watchSession } from "../../AccountPanel";
import { App } from "./App";
import { applyAppearance } from "./appearance";

applyAppearance();
watchSession();
createRoot(document.getElementById("root")!).render(<App />);
