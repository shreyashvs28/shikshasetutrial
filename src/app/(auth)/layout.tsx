import Link from "next/link"

import { AuthShowcase } from "@/components/auth/auth-showcase"
import { DeviceMarker } from "@/components/auth/device-marker"
import { Logo } from "@/components/brand/logo"
import { PageTransition } from "@/components/motion/page-transition"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { siteConfig } from "@/config/site"

/** Split layout: brand panel (large screens) beside a single centered form. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <DeviceMarker />
      <AuthShowcase />
      <div className="flex min-w-0 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            aria-label={`${siteConfig.name} home`}
            className="rounded-md outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring lg:invisible"
          >
            <Logo />
          </Link>
          <ThemeToggle />
        </header>
        <main
          id="main"
          className="flex flex-1 justify-center px-5 pt-6 pb-16 sm:items-center sm:px-8 sm:pt-0"
        >
          <div className="w-full max-w-[25rem] animate-in duration-500 ease-out-quint fade-in slide-in-from-bottom-2">
            <PageTransition>{children}</PageTransition>
          </div>
        </main>
      </div>
    </div>
  )
}
