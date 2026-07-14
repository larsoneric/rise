import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ColorSchemeScript, MantineProvider } from "@mantine/core";
import App from "./App";
import { theme } from "./theme";
import "@mantine/core/styles.css";
import "./index.css";

// defaultColorScheme="auto" = prefers-color-scheme, with Mantine persisting a manual
// override device-locally — matching the resolved mode-selection decision.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ColorSchemeScript defaultColorScheme="auto" />
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </MantineProvider>
  </StrictMode>,
);
