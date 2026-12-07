// One consistent stroke icon set (24px grid, 1.75 stroke), so pages never mix styles.
const PATHS = {
  overview: "M4 13h6V4H4zM14 20h6v-9h-6zM14 8h6V4h-6zM4 20h6v-3H4z",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.500 18.400 12 21c-2.500-2.600-3.800-5.600-3.800-9S9.500 5.600 12 3z",
  incident: "M12 3 2.500 19.500h19zM12 10v4.500M12 17.500h.01",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  shield: "M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6zM9 12l2 2 4-4",
  deploy: "M12 3c3.500 2 5.500 5 5.500 9l-2 3h-7l-2-3c0-4 2-7 5.500-9zM9.500 18l-.5 3 3-1.500L15 21l-.5-3M12 9.500h.01",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  pulse: "M3 12h4l2.500-6 4 12 2.500-6H21",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.400 15a1.700 1.700 0 0 0 .3 1.900l.1.100a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.900-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.900.3l-.1.100a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.900 1.700 1.700 0 0 0-1.500-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.100 1.700 1.700 0 0 0-.3-1.900l-.1-.1a2 2 0 1 1 2.800-2.800l.1.100a1.700 1.700 0 0 0 1.900.3H9a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.900-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.100a1.700 1.700 0 0 0-.3 1.900V9a1.700 1.700 0 0 0 1.500 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.500 1z",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  chevron: "m9 6 6 6-6 6",
  back: "m15 6-6 6 6 6",
  refresh: "M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12M18 6 6 18",
  check: "m5 12.500 4.500 4.500L19 7.500",
  bolt: "M13 3 5 14h6l-1 7 8-11h-6z",
  eye: "M2 12s3.500-6.500 10-6.500S22 12 22 12s-3.500 6.500-10 6.500S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  public: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v4l3 2",
  cart: "M3 4h2.500l2.200 10.500a1 1 0 0 0 1 .8h8.500a1 1 0 0 0 1-.8L20 8H6.500M9.500 19.500h.01M17 19.500h.01",
  card: "M3 6.500A1.500 1.500 0 0 1 4.500 5h15A1.500 1.500 0 0 1 21 6.500v11a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500zM3 10h18M7 15h3",
  home: "M3 11 12 4l9 7M5.500 9.500V20h13V9.500M10 20v-5h4v5",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  );
}

// Each demo website keeps its own identity wherever AgentOps shows it.
export const SITE_BRAND: Record<string, { color: string; icon: IconName }> = {
  shopflow: { color: "#ea580c", icon: "cart" },
  payflow: { color: "#0a8f7a", icon: "card" },
  bookease: { color: "#0b6bcb", icon: "home" },
};

export function SiteLogo({ name, size = 32 }: { name: string; size?: number }) {
  const brand = SITE_BRAND[name] ?? { color: "#475569", icon: "globe" as IconName };
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-lg text-white" style={{ width: size, height: size, background: brand.color }} aria-hidden="true">
      <Icon name={brand.icon} size={Math.round(size * 0.55)} />
    </span>
  );
}
