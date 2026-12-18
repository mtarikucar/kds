import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import MenuImportTab from "./MenuImportTab";

const { photosMutate, sourceMutate, status } = vi.hoisted(() => ({
  photosMutate: vi.fn(),
  sourceMutate: vi.fn(),
  status: { current: { configured: true, welcomeAvailable: true } as any },
}));
vi.mock("../../../features/menu/menuApi", () => ({
  useParseMenuPhotos: () => ({ mutateAsync: photosMutate, isPending: false }),
  useParseMenuSource: () => ({ mutateAsync: sourceMutate, isPending: false }),
  useMenuImportStatus: () => ({ data: status.current }),
  useCommitMenuImport: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
// Stand-in for the paid-feature gate: renders an upsell instead of children.
vi.mock("../../../components/subscriptions/FeatureGate", () => ({
  default: () => <div data-testid="upsell">upsell</div>,
}));
vi.mock("../../../hooks/useCountryProfile", () => ({
  useCountryProfile: () => ({
    countryCode: "TR",
    taxRates: [0, 1, 10, 20],
    defaultTaxRate: 10,
  }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, d?: any) =>
      typeof d === "string" ? d : (d?.defaultValue ?? k),
  }),
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

describe("MenuImportTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    status.current = { configured: true, welcomeAvailable: true };
  });

  it("shows the upload step, not a purchase screen, while the free first import is unused", () => {
    render(<MenuImportTab />);
    expect(screen.queryByTestId("upsell")).not.toBeInTheDocument();
    expect(screen.getByText("Fotoğraf veya PDF seç")).toBeInTheDocument();
  });

  it("keeps the paid gate once the free import is spent", () => {
    status.current = { configured: true, welcomeAvailable: false };
    render(<MenuImportTab />);
    expect(screen.getByTestId("upsell")).toBeInTheDocument();
  });

  it("sends a chosen PDF through the document parser", async () => {
    sourceMutate.mockResolvedValue({ categories: [] });
    const { container } = render(<MenuImportTab />);
    const inputs = container.querySelectorAll('input[type="file"]');
    const pdf = new File(["%PDF"], "menu.pdf", { type: "application/pdf" });
    fireEvent.change(inputs[1], { target: { files: [pdf] } });
    fireEvent.click(screen.getByText("PDF'i dijitalleştir"));
    await vi.waitFor(() =>
      expect(sourceMutate).toHaveBeenCalledWith({ file: pdf }),
    );
    expect(photosMutate).not.toHaveBeenCalled();
  });
});
