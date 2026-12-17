import { createRoot } from "react-dom/client";
import App from "./app/App.tsx";
import { initTheme } from "./app/utils/theme";
import "./styles/index.css";

// Attaches the system-theme watcher (inline script in index.html already
// applied the initial class to avoid flash).
initTheme();

createRoot(document.getElementById("root")!).render(<App />);