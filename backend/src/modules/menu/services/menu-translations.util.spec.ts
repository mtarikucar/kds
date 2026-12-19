import {
  mergeMenuTranslations,
  sanitizeMenuTranslations,
} from "./menu-translations.util";

describe("menu translations util", () => {
  it("keeps known languages and text fields only", () => {
    expect(
      sanitizeMenuTranslations({
        en: { name: "  Lentil   soup ", description: "", price: 5 },
        xx: { name: "nope" },
        ru: "bad",
        ar: { name: "" },
      }),
    ).toEqual({ en: { name: "Lentil soup" } });
  });

  it("returns null for empty or invalid input", () => {
    expect(sanitizeMenuTranslations(null)).toBeNull();
    expect(sanitizeMenuTranslations([])).toBeNull();
    expect(sanitizeMenuTranslations({ en: {} })).toBeNull();
  });

  it("caps long text", () => {
    const out = sanitizeMenuTranslations({ en: { name: "a".repeat(500) } });
    expect(out?.en?.name).toHaveLength(120);
  });

  it("does not overwrite hand-edited entries by default", () => {
    const merged = mergeMenuTranslations(
      { en: { name: "Grandma's soup" } },
      { en: { name: "Lentil soup", description: "Hot" }, ru: { name: "Суп" } },
      false,
    );
    expect(merged).toEqual({
      en: { name: "Grandma's soup", description: "Hot" },
      ru: { name: "Суп" },
    });
  });

  it("overwrites when asked", () => {
    const merged = mergeMenuTranslations(
      { en: { name: "Grandma's soup" } },
      { en: { name: "Lentil soup" } },
      true,
    );
    expect(merged).toEqual({ en: { name: "Lentil soup" } });
  });
});
