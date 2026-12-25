import { integratorMessage } from "./integrator-message";

const refusal = (data: unknown) => ({
  message: "Request failed with status code 422",
  response: { data },
});

describe("integratorMessage", () => {
  it("prefers what the integrator said", () => {
    expect(
      integratorMessage(
        refusal({ message: "Hata", errors: [{ detail: "ETIKET HATALI" }] }),
      ),
    ).toBe("Hata: ETIKET HATALI");
    expect(
      integratorMessage(
        refusal({ Message: "Hata", Errors: [{ Description: "VKN yok" }] }),
      ),
    ).toBe("Hata: VKN yok");
    expect(
      integratorMessage(refusal({ invalidFields: [{ description: "Tarih" }] })),
    ).toBe("Tarih");
  });

  it("falls back to the error itself", () => {
    expect(integratorMessage(refusal("<html>"))).toMatch(/422/);
    expect(integratorMessage(new Error("timeout"))).toBe("timeout");
  });
});
