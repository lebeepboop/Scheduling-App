import type { AppProps } from "next/app";
import Head from "next/head";
import { Fraunces, Inter } from "next/font/google";
import "../styles/globals.css";

// Display serif for headings, Inter for everything else.
// Exposed as CSS variables; styles/globals.css maps them to --font-display / --font-sans.
const fraunces = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-fraunces",
  display: "swap",
});
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#111113" />
        <title>ShiftKelas</title>
      </Head>
      <div className={`app-root ${fraunces.variable} ${inter.variable}`}>
        <Component {...pageProps} />
      </div>
    </>
  );
}
