import { ImageResponse } from "next/og";

export const OG_ALT = "Word Antakshari — Live Multiplayer English Word-Chain Arcade";
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

const TILES = [
  { ch: "W", pts: "4", lit: false },
  { ch: "O", pts: "1", lit: false },
  { ch: "R", pts: "1", lit: false },
  { ch: "D", pts: "2", lit: true },
];

export function renderOgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 68px",
          background:
            "radial-gradient(circle at 20% 20%, #103A2B 0%, #070B0A 55%, #050807 100%)",
          color: "#FFFFFF",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top Row: Live Pill + Modes */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "10px 22px",
              borderRadius: "999px",
              border: "1px solid rgba(46,229,157,0.45)",
              background: "rgba(46,229,157,0.12)",
              color: "#7BFFC8",
              fontSize: 22,
              fontWeight: 700,
            }}
          >
            <span>⚡ REAL-TIME WORD DUEL</span>
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>
            15s Turns • Live Typing • Daily Sprint
          </div>
        </div>

        {/* Center Hero */}
        <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            {TILES.map((t) => (
              <div
                key={t.ch}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 88,
                  height: 98,
                  borderRadius: 16,
                  background: t.lit ? "#2EE59D" : "#EDE7D6",
                  color: t.lit ? "#04140D" : "#151A18",
                  fontSize: 52,
                  fontWeight: 900,
                  boxShadow: t.lit
                    ? "0 8px 0 #128457, 0 0 36px rgba(46,229,157,0.45)"
                    : "0 8px 0 #8F8977",
                  position: "relative",
                }}
              >
                <span>{t.ch}</span>
                <span
                  style={{
                    position: "absolute",
                    bottom: 8,
                    right: 10,
                    fontSize: 16,
                    fontWeight: 800,
                    opacity: 0.65,
                  }}
                >
                  {t.pts}
                </span>
              </div>
            ))}
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 16 }}>
              <span style={{ fontSize: 74, fontWeight: 900, letterSpacing: "-2px", lineHeight: 1 }}>
                Antakshari
              </span>
              <span style={{ fontSize: 26, color: "rgba(255,255,255,0.72)", marginTop: 10 }}>
                Play 1v1 PvP, Daily Sprint, or challenge WordBot Titan
              </span>
            </div>
          </div>

          {/* Example Chain */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "16px",
              marginTop: 10,
              fontSize: 28,
              fontWeight: 800,
              letterSpacing: "2px",
            }}
          >
            <div
              style={{
                display: "flex",
                padding: "12px 22px",
                borderRadius: 16,
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span>APPL</span>
              <span style={{ color: "#7BFFC8" }}>E</span>
            </div>
            <span style={{ color: "rgba(255,255,255,0.4)" }}>→</span>
            <div
              style={{
                display: "flex",
                padding: "12px 22px",
                borderRadius: 16,
                background: "rgba(46,229,157,0.14)",
                border: "1px solid rgba(46,229,157,0.45)",
              }}
            >
              <span style={{ color: "#7BFFC8" }}>E</span>
              <span>LEPHAN</span>
              <span style={{ color: "#FBBF24" }}>T</span>
            </div>
            <span style={{ color: "rgba(255,255,255,0.4)" }}>→</span>
            <div
              style={{
                display: "flex",
                padding: "12px 22px",
                borderRadius: 16,
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span style={{ color: "#FBBF24" }}>T</span>
              <span>IGER</span>
            </div>
          </div>
        </div>

        {/* Bottom Row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255,255,255,0.1)",
            paddingTop: 22,
            fontSize: 22,
            color: "rgba(255,255,255,0.65)",
          }}
        >
          <span>🔥 Built by Gautam Dev Grover</span>
          <span style={{ color: "#7BFFC8", fontWeight: 700 }}>
            {(process.env.NEXT_PUBLIC_APP_ORIGIN || "Word Antakshari • Play Live Online")
              .replace(/^https?:\/\//, "")
              .replace(/\/+$/, "")}
          </span>
        </div>
      </div>
    ),
    { ...OG_SIZE }
  );
}
