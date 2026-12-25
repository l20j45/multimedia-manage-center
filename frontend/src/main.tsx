import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource-variable/inter";
import "@fontsource/instrument-serif";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";

// Android (APK): el WebView no soporta env(safe-area-inset-*) de CSS — reservamos
// un margen fijo arriba para la status bar/notch, independiente del fix nativo.
if (/Android/.test(navigator.userAgent) && "__TAURI_INTERNALS__" in window) {
  document.documentElement.classList.add("android-app");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// PWA: registra el service worker SOLO en producción (en dev interfiere con HMR)
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => {
      /* la app funciona igual sin SW */
    });
}
