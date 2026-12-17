/** The browser, sent as the event's client: `Chrome` / `160`, from User-Agent Client Hints where available. */

interface UADataBrand {
  brand: string;
  version: string;
}

const KNOWN_BRANDS = ["Google Chrome", "Microsoft Edge", "Opera", "Brave", "Chromium"];

export function browserInfo(): { name?: string; version?: string } {
  if (typeof navigator === "undefined") return {};
  const brands: UADataBrand[] | undefined = (navigator as any).userAgentData?.brands;
  if (Array.isArray(brands)) {
    const brand = KNOWN_BRANDS.map((name) => brands.find((b) => b.brand === name)).find(Boolean);
    if (brand) return { name: brand.brand.replace(/^Google /, "").replace(/^Microsoft /, ""), version: brand.version };
  }
  const ua = navigator.userAgent || "";
  const patterns: Array<[string, RegExp]> = [
    ["Edge", /Edg\/(\d+)/],
    ["Opera", /OPR\/(\d+)/],
    ["Firefox", /Firefox\/(\d+)/],
    ["Chrome", /Chrome\/(\d+)/],
    ["Safari", /Version\/(\d+).*Safari/],
  ];
  for (const [name, pattern] of patterns) {
    const match = ua.match(pattern);
    if (match) return { name, version: match[1] };
  }
  return {};
}
