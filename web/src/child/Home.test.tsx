import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderApp } from "../test/render";
import ChildHome from "./Home";

function mockAthletes(payload: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(payload),
    }),
  );
}

describe("ChildHome", () => {
  it("shows the empty state when no athletes exist", async () => {
    mockAthletes([]);
    renderApp(<ChildHome />);
    expect(await screen.findByText("No athletes set up yet")).toBeInTheDocument();
    expect(screen.getByText("Ask a parent to add you in Admin.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Admin" })).toBeInTheDocument();
  });

  it("shows the athlete picker when athletes exist", async () => {
    mockAthletes([
      {
        id: "a1",
        name: "Miles",
        birthYear: 2015,
        avatarColor: "blue",
        preferences: null,
        createdAt: new Date().toISOString(),
      },
    ]);
    renderApp(<ChildHome />);
    expect(await screen.findByText("Miles")).toBeInTheDocument();
    expect(screen.getByText("Who's training today?")).toBeInTheDocument();
  });
});
