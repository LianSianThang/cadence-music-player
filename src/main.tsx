import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { DesktopWidget } from "./components/DesktopWidget";
import "./index.css";

const isWidget = new URLSearchParams(window.location.search).get("view") === "widget";
if (isWidget) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  const rootEl = document.getElementById("root");
  if (rootEl) rootEl.style.background = "transparent";
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{isWidget ? <DesktopWidget /> : <App />}</React.StrictMode>,
);
