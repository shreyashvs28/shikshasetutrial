import { Fraunces, Geist, Geist_Mono } from "next/font/google"

import { cn } from "@/lib/utils"

/*
 * The app's fonts, shared by the root layout and the global error page (which renders
 * its own <html> and would otherwise fall back to system fonts).
 */

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
  display: "swap",
})

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
})

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  // Italic is loaded so <em> in display headings uses real italic forms, not a fake slant.
  style: ["normal", "italic"],
  // Optical size only: the SOFT axis was never varied and roughly doubled each file.
  axes: ["opsz"],
  display: "swap",
})

/** Class names that define the font CSS variables. Put them on <html>. */
export const fontVariables = cn(geistSans.variable, geistMono.variable, fraunces.variable)
