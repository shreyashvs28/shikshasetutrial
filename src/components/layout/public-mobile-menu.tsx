"use client"

import { Dialog } from "@base-ui/react/dialog"
import { MenuIcon, ShieldCheckIcon, XIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"
import { useState } from "react"

import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Button } from "@/components/ui/button"
import { NAV_FORWARD } from "@/components/motion/transitions"
import { POST_SIGN_IN_PATH } from "@/lib/auth-routes"
import { cn } from "@/lib/utils"

import { PUBLIC_NAV, useIsCurrent } from "./public-nav"

const LINKS: { href: Route; label: string }[] = [
  ...PUBLIC_NAV,
  { href: "/verify-coupon", label: "Check a coupon" },
]

/**
 * The public site's menu on phones and small tablets: a sheet from the right with the
 * links, sign-in and the theme switch. Base UI's Dialog traps focus, closes on Escape and
 * returns focus to the menu button.
 */
export function PublicMobileMenu({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false)
  const isCurrent = useIsCurrent()
  const close = () => setOpen(false)

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        render={<Button variant="ghost" size="icon" className="md:hidden" />}
        aria-label="Open menu"
      >
        <MenuIcon className="size-5" aria-hidden />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/30 backdrop-blur-[2px] transition-opacity duration-200 ease-out-quint data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/50" />
        <Dialog.Popup className="fixed inset-y-0 right-0 z-50 flex w-[min(22rem,calc(100%-3rem))] flex-col border-l border-border bg-popover text-popover-foreground shadow-xl outline-hidden transition-[translate,opacity] duration-300 ease-out-quint data-ending-style:translate-x-full data-starting-style:translate-x-full">
          <div className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-border/70 pr-3 pl-5">
            <Dialog.Title className="text-sm font-semibold tracking-tight">Menu</Dialog.Title>
            <Dialog.Close render={<Button variant="ghost" size="icon" />} aria-label="Close menu">
              <XIcon className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto p-3">
            <ul className="grid gap-0.5">
              {LINKS.map((item) => {
                const current = isCurrent(item.href)
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      transitionTypes={NAV_FORWARD}
                      onClick={close}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex min-h-12 items-center gap-3 rounded-lg px-3 text-[0.9375rem] font-medium outline-hidden transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring",
                        current && "bg-accent text-foreground",
                      )}
                    >
                      {item.href === "/verify-coupon" ? (
                        <ShieldCheckIcon className="size-4 text-muted-foreground" aria-hidden />
                      ) : null}
                      {item.label}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>
          <div className="grid shrink-0 gap-4 border-t border-border/70 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {signedIn ? (
              <Button
                size="lg"
                variant="brand"
                nativeButton={false}
                render={<Link href={POST_SIGN_IN_PATH} prefetch={false} onClick={close} />}
              >
                My dashboard
              </Button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="lg"
                  variant="outline"
                  nativeButton={false}
                  render={<Link href="/login" prefetch={false} onClick={close} />}
                >
                  Sign in
                </Button>
                <Button
                  size="lg"
                  variant="brand"
                  nativeButton={false}
                  render={<Link href="/signup" prefetch={false} onClick={close} />}
                >
                  Get started
                </Button>
              </div>
            )}
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-muted-foreground" aria-hidden>
                Theme
              </p>
              <ThemeToggle size="lg" />
            </div>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
