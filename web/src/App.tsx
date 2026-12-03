import { useEffect } from "react";
import AppPage from "./AppPage";
import Landing from "./Landing";
import { Footer, Header } from "./Shell";
import { normalizeUrl, useLocation } from "./router";

normalizeUrl();

export default function App() {
  const { path } = useLocation();
  useEffect(() => {
    document.title = path === "/app" ? "Spacefill app" : "Spacefill: your withdrawal, finished";
  }, [path]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Header />
      {path === "/app" ? <AppPage /> : <Landing />}
      <Footer />
    </>
  );
}
