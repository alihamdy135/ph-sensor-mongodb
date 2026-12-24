import "./styles.css";

export const metadata = {
  title: { default: "Compound Screening | pH, Color and Temperature", template: "%s | Compound Screening" },
  description: "Screen a supplied compound panel using measured pH, RGB color and temperature. Candidate results are unvalidated estimates.",
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
