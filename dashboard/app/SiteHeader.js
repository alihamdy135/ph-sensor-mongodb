import Link from "next/link";

export default function SiteHeader({ active }) {
  return <header className="site-header">
    <Link className="brand" href="/">
      <span className="brand-mark" aria-hidden="true">pH</span>
      PH Sensor
    </Link>
    <nav className="site-nav" aria-label="Main navigation">
      <Link href="/" aria-current={active === "prediction" ? "page" : undefined}>Prediction</Link>
      <Link href="/telemetry" aria-current={active === "monitor" ? "page" : undefined}>Sensor monitor</Link>
    </nav>
  </header>;
}
