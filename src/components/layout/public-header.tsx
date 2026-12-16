import { getSessionCookie } from "better-auth/cookies"
import Link from "next/link"
import { headers } from "next/headers"
import { Suspense } from "react"

import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Button } from "@/components/ui/button"
import { siteConfig } from "@/config/site"
import { AUTH_COOKIE_PREFIX, POST_SIGN_IN_PATH } from "@/lib/auth-routes"

import { PublicMobileMenu } from "./public-mobile-menu"
import { PublicNav } from "./public-nav"

/**
 * Signed-in visitors get a link to their dashboard. Reads only the cookie (no
 * database call), so it stays cheap on every public page view; /auth/continue
 * checks the session for real.
 */
async function AccountLinks() {
  const signedIn = getSessionCookie(await headers(), { cookiePrefix: AUTH_COOKIE_PREFIX }) !== null
  return (
    <>
      {signedIn ? (
        <Button
          variant="outline"
          className="hidden sm:inline-flex"
          nativeButton={false}
          render={<Link href={POST_SIGN_IN_PATH} prefetch={false} />}
        >
          My dashboard
        </Button>
      ) : (
        <>
          {/* No prefetch: the auth pages' form code isn't worth loading on every public page. */}
          <Button
            variant="ghost"
            className="hidden md:inline-flex"
            nativeButton={false}
            render={<Link href="/login" prefetch={false} />}
          >
            Sign in
          </Button>
          <Button
            variant="brand"
            className="px-3.5 sm:px-4"
            nativeButton={false}
            render={<Link href="/signup" prefetch={false} />}
          >
            Get started
          </Button>
        </>
      )}
      <PublicMobileMenu signedIn={signedIn} />
    </>
  )
}

/** Top bar for the public site (landing, catalog, class pages). */
export function PublicHeader() {
  return (
    <header
      className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/65"
      style={{ viewTransitionName: "site-header" }}
    >
      <div className="page-container flex h-16 items-center gap-4 sm:gap-8">
        <Link
          href="/"
          aria-label={`${siteConfig.name} home`}
          className="shrink-0 rounded-md outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <Logo />
        </Link>
        <PublicNav />
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle className="hidden md:inline-flex" />
          <Suspense fallback={<span aria-hidden className="inline-block h-10 w-36" />}>
            <AccountLinks />
          </Suspense>
        </div>
      </div>
    </header>
  )
}
