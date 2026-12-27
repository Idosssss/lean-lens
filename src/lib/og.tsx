import { ImageResponse } from "next/og";

/** Link previews (Slack, WhatsApp, mail, social sites): one card in the site's glass-on-grid look. */
export const OG_SIZE = { width: 1200, height: 630 };

const LOGO = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzMiAzMiI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJiIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjM0Y5REZGIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMDA1NUQ0Ii8+PC9saW5lYXJHcmFkaWVudD48bGluZWFyR3JhZGllbnQgaWQ9InMiIHgxPSIwIiB5MT0iMCIgeDI9IjAiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iLjI4Ii8+PHN0b3Agb2Zmc2V0PSIuNSIgc3RvcC1jb2xvcj0iI2ZmZiIgc3RvcC1vcGFjaXR5PSIwIi8+PC9saW5lYXJHcmFkaWVudD48L2RlZnM+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iOC41IiBmaWxsPSJ1cmwoI2IpIi8+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iOC41IiBmaWxsPSJ1cmwoI3MpIi8+PGNpcmNsZSBjeD0iMTQiIGN5PSIxNCIgcj0iNy42IiBmaWxsPSIjZmZmIiBmaWxsLW9wYWNpdHk9Ii4xMiIgc3Ryb2tlPSIjZmZmIiBzdHJva2Utd2lkdGg9IjIuMyIvPjxwYXRoIGQ9Ik0xOS43IDE5LjcgMjUuMiAyNS4yIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iMyIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PHBhdGggZD0iTTExLjQgMTAuMnY3LjZNMTEuNCAxNEgxNyIgc3Ryb2tlPSIjZmZmIiBzdHJva2Utd2lkdGg9IjIuMSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBmaWxsPSJub25lIi8+PC9zdmc+Cg==";

export function ogImage({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  // Long names shrink rather than overflow the card.
  const size = title.length > 46 ? 54 : title.length > 30 ? 66 : 80;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          padding: 56,
          background: "linear-gradient(135deg, #dbe8ff 0%, #eef1f6 45%, #e6e0ff 100%)",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "52px 60px",
            borderRadius: 40,
            background: "rgba(255,255,255,0.72)",
            border: "2px solid rgba(255,255,255,0.95)",
            boxShadow: "0 30px 60px -30px rgba(16,24,40,0.35)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- rendered to a PNG by next/og, not a page */}
            <img src={LOGO} width={64} height={64} alt="" />
            <div style={{ display: "flex", fontSize: 36, fontWeight: 700, color: "#0f172a" }}>
              Lean<span style={{ color: "#1a73e8", marginLeft: 8 }}>Lens</span>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", fontSize: 28, color: "#5b6475", letterSpacing: 1 }}>{eyebrow}</div>
            <div style={{ display: "flex", fontSize: size, fontWeight: 800, color: "#0b1220", lineHeight: 1.08, letterSpacing: -1.5 }}>{title}</div>
            <div style={{ display: "flex", fontSize: 30, color: "#3d4656", lineHeight: 1.35, maxWidth: 940 }}>{subtitle}</div>
          </div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      // The card depends only on the address, so the CDN keeps it: drawing one costs up to half a second of server time.
      headers: { "Cache-Control": "public, max-age=86400, s-maxage=31536000, stale-while-revalidate=31536000" },
    },
  );
}
