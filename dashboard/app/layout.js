import "./styles.css";

export const metadata = {
  title: "PH Sensor | Water analysis",
  description: "Monitor sample measurements, conductivity, indicator color and device state.",
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
