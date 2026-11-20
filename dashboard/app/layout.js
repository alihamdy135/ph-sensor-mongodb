import "./styles.css";

export const metadata = {
  title: { default: "PH Sensor | Sample prediction", template: "%s | PH Sensor" },
  description: "Analyze sample pH, temperature and indicator color or monitor Raspberry Pi sensor readings.",
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
