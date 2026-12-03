import React from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.jsx";
import "./styles.css";

registerSW({ immediate: true });

// Ask the browser to keep our storage (so it is not cleared under storage pressure).
navigator.storage?.persist?.().catch(() => {});

createRoot(document.getElementById("root")).render(<App />);
