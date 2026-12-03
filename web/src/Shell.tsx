import type { ReactNode } from "react";
import { CHAIN_LIST, EXPLORERS, REPO } from "./config";
import { Link, navigate, useLocation } from "./router";
import { Mark } from "./ui";
import { addrUrl } from "./util";

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** A link to a section of the landing page, from anywhere. */
export function SectionLink({ id, children }: { id: string; children: ReactNode }) {
  const { path } = useLocation();
  return (
    <a
      href={`/#${id}`}
      onClick={(e) => {
        e.preventDefault();
        if (path === "/") {
          history.replaceState({}, "", `/#${id}`);
          scrollToId(id);
        } else {
          navigate("/");
          setTimeout(() => scrollToId(id), 60);
        }
      }}
    >
      {children}
    </a>
  );
}

export function Header() {
  const { path } = useLocation();
  const onApp = path === "/app";
  return (
    <header className="top">
      <div className="wrap bar">
        <Link to="/" className="brand" aria-label="Spacefill, home">
          <Mark />
          <span>Spacefill</span>
        </Link>
        <nav className="nav" aria-label="Main">
          {onApp ? (
            <>
              <Link to="/">Overview</Link>
              <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
            </>
          ) : (
            <>
              <SectionLink id="how">How it works</SectionLink>
              <SectionLink id="proof">Live proof</SectionLink>
              <a className="nav-gh" href={REPO} target="_blank" rel="noreferrer">GitHub</a>
            </>
          )}
        </nav>
        {!onApp && (
          <Link to="/app" className="btn primary small">
            Open the app
          </Link>
        )}
      </div>
    </header>
  );
}

export function Footer() {
  const { path } = useLocation();
  return (
    <footer className="site-foot">
      <div className="wrap">
        <div className="foot-cta">
          <h2>Your withdrawal, finished.</h2>
          {path === "/app" ? (
            <Link to="/" className="btn primary">
              How it works
            </Link>
          ) : (
            <Link to="/app" className="btn primary">
              Open the app
            </Link>
          )}
        </div>
        <div className="foot-grid">
          {CHAIN_LIST.map((c) => (
            <div key={c.key}>
              <p className="eyebrow">{c.name}</p>
              <ul className="addrs">
                <li>
                  <span>Desk, on Sepolia</span>
                  <a href={addrUrl("sepolia", c.desk)} target="_blank" rel="noreferrer"><code>{c.desk}</code></a>
                </li>
                <li>
                  <span>Reactive, on Lasna</span>
                  <a href={`${EXPLORERS.lasna}/address/${c.reactive}`} target="_blank" rel="noreferrer"><code>{c.reactive}</code></a>
                </li>
              </ul>
            </div>
          ))}
          <div>
            <p className="eyebrow">Source</p>
            <ul className="addrs">
              <li>
                <span>Code, tests and census</span>
                <a href={REPO} target="_blank" rel="noreferrer">github.com/Techkeyy/spacefill</a>
              </li>
              <li>
                <span>Status</span>
                <span>Testnet only. Nothing here touches real money.</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
