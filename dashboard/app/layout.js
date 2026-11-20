import "./styles.css";

export const metadata = {
  title: "PH Sensor | Water analysis",
  description: "Predict acidity, conductivity band, expected indicator color and compound match from temperature, pH and RGB.",
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
