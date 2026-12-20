import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_k: string, d?: any, o?: any) => {
      const s = typeof d === "string" ? d : "";
      const vars = typeof d === "object" ? d : o;
      return s.replace(/{{(\w+)}}/g, (_: string, v: string) =>
        String(vars?.[v] ?? ""),
      );
    },
  }),
}));
vi.mock("../ui/Modal", () => ({
  default: ({ isOpen, children }: any) =>
    isOpen ? <div>{children}</div> : null,
}));

const state: any = {};
const mutate = vi.fn();
vi.mock("../../features/menu/productMediaApi", () => ({
  hasQuotaLeft: (q: any) => !!q && (q.limit === -1 || q.remaining > 0),
  useProductMediaConfig: () => ({ data: state.config }),
  useBulkPhotoStatus: () => ({ data: state.bulk }),
  useStartBulkPhotos: () => ({ mutate, isPending: false }),
}));

import BulkAiPhotosButton from "./BulkAiPhotosButton";

const idle = { running: false, total: 0, done: 0, failed: 0, startedAt: null };

describe("BulkAiPhotosButton", () => {
  beforeEach(() => {
    mutate.mockReset();
    state.config = {
      configured: true,
      photos: { used: 0, limit: 100, remaining: 40 },
      videos: { used: 0, limit: 0, remaining: 0 },
    };
    state.bulk = { available: true, missing: 12, run: idle };
  });

  it("shows the missing count and starts a run after confirming", () => {
    render(<BulkAiPhotosButton />);
    fireEvent.click(screen.getByText("Eksik fotoğrafları üret (12)"));
    expect(screen.getByText(/12 ürün var/)).toBeTruthy();
    fireEvent.click(screen.getByText("Üretmeye başla"));
    expect(mutate).toHaveBeenCalled();
  });

  it("shows progress while running", () => {
    state.bulk = {
      available: true,
      missing: 8,
      run: { running: true, total: 12, done: 3, failed: 1, startedAt: "x" },
    };
    render(<BulkAiPhotosButton />);
    expect(screen.getByText("Fotoğraflar üretiliyor 4/12")).toBeTruthy();
  });

  it("hides when nothing is missing or no image provider", () => {
    state.bulk = { available: true, missing: 0, run: idle };
    const { container, rerender } = render(<BulkAiPhotosButton />);
    expect(container.textContent).toBe("");
    state.bulk = { available: false, missing: 5, run: idle };
    rerender(<BulkAiPhotosButton />);
    expect(container.textContent).toBe("");
  });

  it("blocks starting without credits", () => {
    state.config.photos = { used: 100, limit: 100, remaining: 0 };
    render(<BulkAiPhotosButton />);
    fireEvent.click(screen.getByText("Eksik fotoğrafları üret (12)"));
    expect(screen.getByText(/hakkınız kalmadı/)).toBeTruthy();
    expect(
      (
        screen
          .getByText("Üretmeye başla")
          .closest("button") as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});
