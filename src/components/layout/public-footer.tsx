import { cacheLife } from "next/cache"
import type { Route } from "next"
import Link from "next/link"

import { Logo } from "@/components/brand/logo"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { siteConfig } from "@/config/site"
import { catalogHref } from "@/lib/catalog"

const COLUMNS: { title: string; links: { href: Route; label: string; prefetch?: false }[] }[] = [
  {
    title: "Find a class",
    links: [
      { href: catalogHref({}) as Route, label: "All classes" },
      { href: catalogHref({ exam: "jee" }) as Route, label: "JEE coaching" },
      { href: catalogHref({ exam: "neet" }) as Route, label: "NEET coaching" },
      { href: catalogHref({ exam: "mht-cet" }) as Route, label: "MHT-CET coaching" },
      { href: catalogHref({ exam: "ca" }) as Route, label: "CA Foundation" },
      { href: catalogHref({ stream: "government" }) as Route, label: "UPSC and MPSC" },
    ],
  },
  {
    title: "Students",
    links: [
      { href: "/signup", label: "Create an account", prefetch: false },
      { href: "/login", label: "Sign in", prefetch: false },
      { href: "/#how-it-works" as Route, label: "How it works" },
      { href: "/verify-coupon", label: "Check a coupon" },
      { href: "/#refer" as Route, label: "Refer a friend" },
      { href: "/#faq" as Route, label: "Questions" },
    ],
  },
]

/** The year, cached for a day so the footer can stay in the static shell. */
async function CurrentYear() {
  "use cache"
  cacheLife("days")
  return <>{new Date().getFullYear()}</>
}

export function PublicFooter() {
  return (
    <footer className="mt-24 border-t border-border bg-sidebar">
      <div className="page-container grid gap-12 py-14 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-w-sm">
          <Link
            href="/"
            aria-label={`${siteConfig.name} home`}
            className="inline-block rounded-md outline-hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            <Logo />
          </Link>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Discounted, single-use coupons for verified coaching classes in Pune. Free for students:
            you pay the class directly, at the lower fee.
          </p>
          <ThemeToggle className="mt-6" />
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2 className="text-eyebrow font-medium text-muted-foreground uppercase">
              {column.title}
            </h2>
            <ul className="mt-4 grid gap-2.5 text-sm">
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    prefetch={link.prefetch}
                    className="rounded-sm text-foreground/85 underline-offset-4 outline-hidden hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="page-container flex flex-wrap items-center justify-between gap-3 py-6 text-meta text-muted-foreground">
          <p>
            © <CurrentYear /> {siteConfig.name}. Made in Pune.
          </p>
          <p>
            Fees shown are each class’s current fee. Your coupon locks the fee on the day you get
            it.
          </p>
        </div>
      </div>
    </footer>
  )
}
