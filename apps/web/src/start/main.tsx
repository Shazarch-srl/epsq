import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SETTINGS_URL } from "../desktop-types.ts";
import { SettingsScreen } from "./SettingsScreen.tsx";
import { StartScreen } from "./StartScreen.tsx";
import "../styles/tokens.css";
import "../styles/app.css";
import "./start.css";

const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element in start.html");

createRoot(root).render(
  <StrictMode>
    {window.epsqDesktop === undefined ? (
      <main className="start">
        <p className="empty">This is EPSq Desktop's start screen: open it in EPSq Desktop.</p>
      </main>
    ) : window.location.href === SETTINGS_URL ? (
      <SettingsScreen bridge={window.epsqDesktop} />
    ) : (
      <StartScreen bridge={window.epsqDesktop} />
    )}
  </StrictMode>,
);
