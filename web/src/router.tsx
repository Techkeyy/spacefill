import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from "react";

// A tiny pushState router: two routes, no dependencies.
export type Loc = { path: "/" | "/app"; params: URLSearchParams };

const EVT = "spacefill:nav";

function read(): Loc {
  const raw = window.location.pathname.replace(/\/+$/, "") || "/";
  const path = raw === "/app" ? "/app" : "/";
  return { path, params: new URLSearchParams(window.location.search) };
}

/** Old deep links used a bare /?w=0x... . Send them to the app, keeping the hash. */
export function normalizeUrl() {
  const { path, params } = read();
  if (path === "/" && params.get("w")) {
    window.history.replaceState({}, "", `/app?${params.toString()}`);
  }
}

export function navigate(to: string, opts?: { replace?: boolean }) {
  if (opts?.replace) window.history.replaceState({}, "", to);
  else window.history.pushState({}, "", to);
  window.dispatchEvent(new Event(EVT));
  window.scrollTo({ top: 0 });
}

export function useLocation(): Loc {
  const [loc, setLoc] = useState<Loc>(read);
  useEffect(() => {
    const on = () => setLoc(read());
    window.addEventListener("popstate", on);
    window.addEventListener(EVT, on);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener(EVT, on);
    };
  }, []);
  return loc;
}

/** An in-app link: normal anchor semantics, but no page reload. */
export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={click} {...rest} />;
}
