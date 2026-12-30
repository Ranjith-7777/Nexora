import type { ReactNode } from "react";

const paths = {
  search: (
    <path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 21 21" />
  ),
  camera: (
    <path d="M4 8h3l1.6-2.5h6.8L17 8h3v11H4zM12 10.2a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2Z" />
  ),
  heart: (
    <path d="M12 20S3.5 15 3.5 9.2C3.5 6.300 5.700 4.500 8 4.500c1.700 0 3.200 1 4 2.500.8-1.500 2.300-2.500 4-2.500 2.300 0 4.500 1.800 4.500 4.700C20.500 15 12 20 12 20Z" />
  ),
  bag: <path d="M5 8h14l1 12H4zM8.500 8V6.500a3.500 3.500 0 0 1 7 0V8" />,
  user: (
    <path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.500 20.500c.6-4 3.700-6 7.500-6s6.900 2 7.500 6" />
  ),
  shop: (
    <path d="M4 10v10h16V10M3 6l1.500-2h15L21 6v2.500a2.500 2.500 0 0 1-4.500 1.500 2.900 2.900 0 0 1-4.500 0 2.900 2.900 0 0 1-4.500 0A2.500 2.500 0 0 1 3 8.500zM9.500 20v-5.500h5V20" />
  ),
  build: <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  down: <path d="m6 9 6 6 6-6" />,
  right: <path d="m9 5 7 7-7 7" />,
  left: <path d="m15 5-7 7 7 7" />,
  check: <path d="m5 12.500 4.500 4.500L19 7" />,
  alert: <path d="M12 4 2.500 20h19zM12 10v4.500M12 17.200v.1" />,
  question: (
    <path d="M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.300v.1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z" />
  ),
  lock: <path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3" />,
  unlock: <path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.800-1.200" />,
  undo: <path d="M4 9h10a6 6 0 0 1 0 12H8M4 9l4.500-4.500M4 9l4.500 4.500" />,
  filter: <path d="M4 7h16M7 12h10M10 17h4" />,
  zoom: (
    <path d="M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13ZM15.500 15.500 21 21M10.500 7.500v6M7.500 10.500h6" />
  ),
  truck: (
    <path d="M3 6h11v10H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17.500 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
  ),
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 22,
  filled = false,
  className,
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[name]}
    </svg>
  );
}
