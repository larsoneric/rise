import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import RiseThemeProvider from "../theme/ThemeProvider";

/**
 * URL-routed fetch mock: exact-path map with a safe default (empty array) for
 * anything unlisted (e.g. the theme fetches RiseThemeProvider always makes).
 */
export function mockApi(routes: Record<string, unknown>) {
  const fn = vi.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = String(input).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    const payload = url in routes ? routes[url] : [];
    return Promise.resolve({ ok: true, json: () => Promise.resolve(payload) });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** Render helper: same provider stack as main.tsx (RiseThemeProvider owns Mantine). */
export function renderApp(ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <RiseThemeProvider>{ui}</RiseThemeProvider>
    </MemoryRouter>,
  );
}
