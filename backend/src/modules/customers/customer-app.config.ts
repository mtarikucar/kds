/**
 * Branded installable customer app (PosSettings.customerAppSettings): the
 * restaurant's own name, icon and colours on the guest's home screen.
 */
export interface CustomerAppConfig {
  /** "Yayında": the QR menu offers the install and serves the manifest. */
  enabled: boolean;
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  /** Server path of the uploaded square icon (uploads/app-icons/…), or null
   * to draw a letter icon in the theme colour. */
  iconPath: string | null;
  /** Long-press shortcuts on the home-screen icon. */
  shortcuts: { orders: boolean; loyalty: boolean };
  publishedAt: string | null;
}

export const DEFAULT_APP: CustomerAppConfig = {
  enabled: false,
  name: "",
  shortName: "",
  themeColor: "#F97316",
  backgroundColor: "#FFFFFF",
  iconPath: null,
  shortcuts: { orders: true, loyalty: true },
  publishedAt: null,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const clean = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f<>]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

export function resolveCustomerAppConfig(raw: unknown): CustomerAppConfig {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const sc = (
    s.shortcuts && typeof s.shortcuts === "object" ? s.shortcuts : {}
  ) as Record<string, unknown>;
  const iconPath =
    typeof s.iconPath === "string" &&
    /^uploads\/app-icons\/[\w.-]+\.png$/.test(s.iconPath)
      ? s.iconPath
      : null;
  return {
    enabled: s.enabled === true,
    name: clean(s.name, 45),
    shortName: clean(s.shortName, 12),
    themeColor: HEX.test(s.themeColor)
      ? s.themeColor.toUpperCase()
      : DEFAULT_APP.themeColor,
    backgroundColor: HEX.test(s.backgroundColor)
      ? s.backgroundColor.toUpperCase()
      : DEFAULT_APP.backgroundColor,
    iconPath,
    shortcuts: { orders: sc.orders !== false, loyalty: sc.loyalty !== false },
    publishedAt: typeof s.publishedAt === "string" ? s.publishedAt : null,
  };
}

/** The app's start page and scope for the address the guest installs from. */
export function appUrls(
  origin: string,
  tenantId: string,
  onPlatformRoot: boolean,
): { start: string; scope: string; orders: string; loyalty: string } {
  const base = onPlatformRoot ? `${origin}/qr-menu/${tenantId}` : origin;
  return {
    start: `${base}${onPlatformRoot ? "" : "/"}?source=app`,
    scope: onPlatformRoot ? `${base}` : `${origin}/`,
    orders: `${base}/orders`,
    loyalty: `${base}/loyalty`,
  };
}

/** Letter icon (first letter of the name) as SVG, rendered to PNG by sharp. */
export function letterIconSvg(
  name: string,
  color: string,
  size: number,
): string {
  const letter = (name.trim()[0] || "H").toLocaleUpperCase("tr-TR");
  const esc = letter.replace(/[&<>"']/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="${color}"/><text x="50" y="52" font-family="Inter, Arial, sans-serif" font-size="56" font-weight="700" fill="#FFFFFF" text-anchor="middle" dominant-baseline="central">${esc}</text></svg>`;
}
