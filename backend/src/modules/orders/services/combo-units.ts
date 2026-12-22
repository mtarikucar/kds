/**
 * A combo line is stored as one 0₺ parent (quantity = number of combos) plus
 * quantity-1 children that carry the money. These helpers answer "which
 * children make up ONE combo" so a line of three menus can be paid, reduced or
 * split one menu at a time.
 */
export interface ComboChild {
  id: string;
  productId: string;
}

/** Children of one component, per single combo. */
export function childrenPerCombo(
  comboQuantity: number,
  children: ComboChild[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of children) {
    counts.set(c.productId, (counts.get(c.productId) ?? 0) + 1);
  }
  return new Map(
    [...counts].map(([productId, n]) => [
      productId,
      comboQuantity > 0 && n % comboQuantity === 0 ? n / comboQuantity : n,
    ]),
  );
}

/** Whether the children divide evenly into `comboQuantity` equal combos. */
export function isDivisibleCombo(
  comboQuantity: number,
  children: ComboChild[],
): boolean {
  if (comboQuantity < 1) return false;
  const counts = new Map<string, number>();
  for (const c of children) {
    counts.set(c.productId, (counts.get(c.productId) ?? 0) + 1);
  }
  return [...counts.values()].every((n) => n % comboQuantity === 0);
}

/** How many combos have at least one child in `taken` (paid / reserved). */
export function combosTouched(
  comboQuantity: number,
  children: ComboChild[],
  taken: (childId: string) => boolean,
): number {
  const per = childrenPerCombo(comboQuantity, children);
  let touched = 0;
  for (const [productId, n] of per) {
    const used = children.filter(
      (c) => c.productId === productId && taken(c.id),
    ).length;
    touched = Math.max(touched, Math.ceil(used / n));
  }
  return Math.min(touched, comboQuantity);
}

/**
 * Pick the children of `combos` whole combos, in the given order, skipping the
 * ones `taken` reports. Returns null when that many free combos do not exist.
 */
export function pickCombos<T extends ComboChild>(
  comboQuantity: number,
  children: T[],
  combos: number,
  taken: (childId: string) => boolean,
): T[] | null {
  const per = childrenPerCombo(comboQuantity, children);
  const picked: T[] = [];
  for (const [productId, n] of per) {
    const free = children.filter(
      (c) => c.productId === productId && !taken(c.id),
    );
    const need = n * combos;
    if (free.length < need) return null;
    picked.push(...free.slice(0, need));
  }
  return picked;
}
