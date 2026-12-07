import { useId } from "react";

/** One outline icon set, 16px, 1.5 stroke, grey by default. */

type P = { size?: number; className?: string };
const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

/**
 * The product mark: a magnifying glass (the lens) holding the turnstile ⊢, the logician's sign for
 * "proves", on a blue tile in the manner of an iOS app icon.
 */
export function Mark({ size = 28 }: P) {
  // The mark appears in the header and the footer: shared gradient ids would make one depend on
  // the other (a hidden first copy blanks the second in some browsers), so each copy has its own.
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bg = `ll-bg-${id}`;
  const sheen = `ll-sheen-${id}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3F9DFF" />
          <stop offset="1" stopColor="#0055D4" />
        </linearGradient>
        <linearGradient id={sheen} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8.5" fill={`url(#${bg})`} />
      <rect width="32" height="32" rx="8.5" fill={`url(#${sheen})`} />
      <rect x="0.5" y="0.5" width="31" height="31" rx="8" fill="none" stroke="#fff" strokeOpacity="0.16" />
      <circle cx="14" cy="14" r="7.6" fill="#fff" fillOpacity="0.12" stroke="#fff" strokeWidth="2.3" />
      <path d="M19.7 19.7 L25.2 25.2" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <path d="M11.4 10.2 V17.8 M11.4 14 H17" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export const FileIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M4 1.75h5.25L12.5 5v9.25H4z" />
    <path d="M9 1.75V5h3.5" />
  </svg>
);
export const FolderIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M1.75 3.75h4.5l1.5 1.5h6.5v7.5H1.75z" />
  </svg>
);
export const ChevronIcon = ({ size = 16, className, open }: P & { open?: boolean }) => (
  <svg {...base(size)} className={className} style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform 120ms ease" }}>
    <path d="M6 3.5 10.5 8 6 12.5" />
  </svg>
);
/** A plain right arrow for "go" links: shaft and head, centred on the text's x-height. */
export const ArrowIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M3 8h9.5M9 4.5 12.5 8 9 11.5" />
  </svg>
);
export const ExternalIcon = ({ size = 14, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M9.5 2.25h4.25V6.5M13.5 2.5 7.5 8.5M12 9.5v4.25H2.25V4H6.5" />
  </svg>
);
export const MenuIcon = ({ size = 20, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M2 4.5h12M2 8h12M2 11.5h12" />
  </svg>
);
/** A panel with a list on its left: opens the file sidebar (distinct from the page menu's three lines). */
export const SidebarIcon = ({ size = 20, className }: P) => (
  <svg {...base(size)} className={className}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
    <path d="M6 2.75v10.5M3.4 5.5h1M3.4 7.75h1M3.4 10h1" />
  </svg>
);
export const CloseIcon = ({ size = 20, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </svg>
);
export const BookIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M2.25 3h4a1.75 1.75 0 0 1 1.75 1.75v8.5a1.25 1.25 0 0 0-1.25-1.25h-4.5zM13.75 3h-4A1.75 1.75 0 0 0 8 4.75v8.5A1.25 1.25 0 0 1 9.25 12h4.5z" />
  </svg>
);
export const HomeIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M2.25 7.25 8 2.5l5.75 4.75v6.5h-3.5v-4h-4.5v4h-3.5z" />
  </svg>
);
export const GitHubIcon = ({ size = 16, className }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className={className}>
    <path
      fill="currentColor"
      d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"
    />
  </svg>
);

export const CheckIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M3 8.5 6.5 12 13 4.5" />
  </svg>
);
export const ChatIcon = ({ size = 16, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M2.25 3.25h11.5v7.5H7l-3.25 2.5v-2.5h-1.5z" />
  </svg>
);

/** Check marks for the trust list: filled shapes carry the status colour. */
export function StatusMark({ tone }: { tone: "positive" | "negative" | "warning" | "neutral" }) {
  if (tone === "positive")
    return (
      <svg className="mark" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="8" fill="rgba(52,199,89,0.16)" />
        <path d="M5.5 9.2 7.8 11.5 12.5 6.5" stroke="#1e7b34" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (tone === "negative")
    return (
      <svg className="mark" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="8" fill="rgba(255,59,48,0.12)" />
        <path d="M6.2 6.2l5.6 5.6M11.8 6.2l-5.6 5.6" stroke="#c4161c" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  if (tone === "warning")
    return (
      <svg className="mark" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="8" fill="rgba(255,149,0,0.15)" />
        <path d="M9 5v5M9 12.6v.1" stroke="#a14a00" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg className="mark" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="8" fill="rgba(120,120,128,0.14)" />
      <path d="M5.8 9h6.4" stroke="#8e8e93" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
