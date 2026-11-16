import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ensureSeed } from "./lib/db";
import { startSync } from "./lib/sync";
import "./styles.css";

async function boot() {
  // Ask the browser to keep our data even when storage runs low.
  void navigator.storage?.persist?.();
  await ensureSeed();
  startSync();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
