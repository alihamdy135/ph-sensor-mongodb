import Link from "next/link";

export default function SiteHeader({ active }) {
  return <header className="site-header">
    <Link className="brand" href="/">
      <span className="brand-mark" aria-hidden="true">pH</span>
      Compound Screen
    </Link>
    <nav className="site-nav" aria-label="Main navigation">
      <Link href="/" aria-current={active === "prediction" ? "page" : undefined}>Compound screen</Link>
      <Link href="/telemetry" aria-current={active === "monitor" ? "page" : undefined}>Live monitor</Link>
    </nav>
  </header>;
}
