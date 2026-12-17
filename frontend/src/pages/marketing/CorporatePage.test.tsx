import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CorporatePage from "./CorporatePage";

describe("CorporatePage", () => {
  it("renders values and sister companies, with no placeholder sections", () => {
    render(
      <MemoryRouter>
        <CorporatePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /ekip/i,
    );
    // Sister companies present
    expect(screen.getByText("Efruze")).toBeInTheDocument();
    expect(screen.getByText("Figurunica")).toBeInTheDocument();
    // No "coming soon" placeholders on a public page
    expect(screen.queryByText(/içerik yakında|Tanıtım içeriği yakında/i)).toBeNull();
    expect(screen.queryByText(/Sosyal sorumluluk/i)).toBeNull();
  });
});
