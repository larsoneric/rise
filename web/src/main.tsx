import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ColorSchemeScript } from "@mantine/core";
import App from "./App";
import RiseThemeProvider from "./theme/ThemeProvider";
import "@mantine/core/styles.css";
import "@mantine/charts/styles.css";
import "./index.css";

// RiseThemeProvider owns the MantineProvider: per-athlete hue palette + auto
// color scheme (prefers-color-scheme with a device-local manual override).
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ColorSchemeScript defaultColorScheme="auto" />
    <BrowserRouter>
      <RiseThemeProvider>
        <App />
      </RiseThemeProvider>
    </BrowserRouter>
  </StrictMode>,
);
