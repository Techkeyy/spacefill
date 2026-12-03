import type { ReactNode } from "react";
// Hand-drawn SVG for Spacefill. Colors come from CSS variables so light and dark both work.
// Motion is plain CSS and is switched off under prefers-reduced-motion (see styles.css).

// The name, drawn: two banks, a missing span, and the slab that fills the space so the money can cross.
export function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 560 470" role="img" aria-labelledby="ha-t ha-d">
      <title id="ha-t">A coin crossing from a layer 2 to Ethereum once Spacefill fills the gap</title>
      <desc id="ha-d">
        Two solid blocks stand apart. The left one is the layer 2, Base or Unichain. The right one is Ethereum. A yellow slab drops into the empty
        space between them, and the coin waiting on the left rolls across to the right.
      </desc>

      <g className="ha-bank ha-left">
        <rect x="0" y="240" width="196" height="230" rx="14" />
        <text x="22" y="284" className="ha-eyebrow">LAYER 2</text>
        <text x="22" y="322" className="ha-name">Base,</text>
        <text x="22" y="354" className="ha-name">Unichain</text>
        <text x="22" y="436" className="ha-note">proven, then left</text>
      </g>
      <g className="ha-bank ha-right">
        <rect x="364" y="240" width="196" height="230" rx="14" />
        <text x="386" y="284" className="ha-eyebrow">ETHEREUM</text>
        <text x="386" y="322" className="ha-name">Your</text>
        <text x="386" y="354" className="ha-name">wallet</text>
        <text x="386" y="436" className="ha-note">paid by the bridge</text>
      </g>

      {/* the empty space */}
      <rect x="204" y="242" width="152" height="84" rx="10" className="ha-gap" />
      <text x="280" y="362" textAnchor="middle" className="ha-note ha-note-out">the last step</text>

      {/* what fills it */}
      <g className="ha-slab">
        <rect x="200" y="240" width="160" height="88" rx="12" />
        <text x="280" y="293" textAnchor="middle" className="ha-slab-name">Spacefill</text>
      </g>

      {/* the withdrawal */}
      <g className="ha-coin">
        <g className="ha-coin-spin">
          <circle r="37" className="ha-coin-face" />
          <path d="M0 -23 L14 1 L0 9 L-14 1 Z M-14 6 L0 14 L14 6 L0 24 Z" className="ha-coin-mark" />
        </g>
      </g>
    </svg>
  );
}

// ---------- How it works: four small drawings ----------

const Frame = ({ children, label }: { children: ReactNode; label: string }) => (
  <svg className="step-art" viewBox="0 0 200 110" role="img" aria-label={label}>
    {children}
  </svg>
);

export function Art1() {
  return (
    <Frame label="A withdrawal leaves a layer 2">
      <rect x="14" y="52" width="86" height="46" rx="8" className="sa-box" />
      <text x="24" y="80" className="sa-text">L2</text>
      <path d="M100 76 H150" className="sa-line sa-grow" />
      <path d="M142 66 L154 76 L142 86" className="sa-stroke" />
      <rect x="160" y="64" width="24" height="24" rx="6" className="sa-token" />
    </Frame>
  );
}

export function Art2() {
  return (
    <Frame label="The owner proves the withdrawal on Ethereum">
      <rect x="40" y="18" width="120" height="74" rx="8" className="sa-box" />
      <text x="54" y="42" className="sa-text">ETHEREUM</text>
      <circle cx="100" cy="66" r="15" className="sa-token" />
      <path d="M92 66 L98 72 L109 59" className="sa-check" />
    </Frame>
  );
}

export function Art3() {
  return (
    <Frame label="Reactive Network watches and waits for the safety window">
      <circle cx="100" cy="55" r="34" className="sa-box" />
      <path d="M100 34 V55 L114 63" className="sa-stroke sa-hand" />
      <path d="M26 55 C 44 24, 80 14, 100 14" className="sa-dash" />
      <path d="M174 55 C 156 24, 120 14, 100 14" className="sa-dash" />
      <circle cx="26" cy="55" r="6" className="sa-dotfill" />
      <circle cx="174" cy="55" r="6" className="sa-dotfill" />
      <text x="100" y="104" textAnchor="middle" className="sa-text">cron tick</text>
    </Frame>
  );
}

export function Art4() {
  return (
    <Frame label="The funds land with the owner">
      <rect x="62" y="30" width="112" height="62" rx="9" className="sa-box" />
      <rect x="130" y="52" width="44" height="20" rx="5" className="sa-fill" />
      <circle cx="144" cy="62" r="4" className="sa-ink" />
      <circle cx="40" cy="22" r="11" className="sa-token sa-drop" />
      <path d="M40 38 V52" className="sa-dash" />
    </Frame>
  );
}
