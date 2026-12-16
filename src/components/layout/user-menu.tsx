"use client"

import { Menu } from "@base-ui/react/menu"
import { ChevronDownIcon, LogOutIcon } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"

import { Spinner } from "@/components/ui/spinner"
import { LOGIN_PATH } from "@/lib/auth-routes"
import { signOutAction } from "@/server/auth/actions"

function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  const letters =
    parts.length > 1
      ? `${parts[0]?.[0] ?? ""}${parts.at(-1)?.[0] ?? ""}`
      : (parts[0] ?? "").slice(0, 2)
  return letters.toUpperCase() || "?"
}

export function UserMenu({
  name,
  email,
  roleLabel,
}: {
  name: string
  email: string
  roleLabel: string
}) {
  const [signingOut, startSignOut] = useTransition()

  return (
    <Menu.Root>
      <Menu.Trigger className="flex h-9 items-center gap-2 rounded-full border border-border bg-card py-0.5 pr-2 pl-0.5 text-sm shadow-xs outline-hidden transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-popup-open:bg-accent">
        <span
          aria-hidden
          className="grid size-8 place-items-center rounded-full bg-brand/14 text-xs font-semibold text-brand-ink"
        >
          {initials(name)}
        </span>
        {/* The name names the button (read on every screen size, shown on wide ones). */}
        <span className="sr-only max-w-36 truncate font-medium xl:not-sr-only xl:block">
          {name}
        </span>
        <span className="sr-only">, account menu</span>
        <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={8} align="end" className="z-50">
          <Menu.Popup className="w-64 origin-(--transform-origin) rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-lg outline-hidden transition-[opacity,scale] duration-150 ease-out-quint data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <div className="px-2.5 pt-2 pb-2.5">
              <p className="truncate text-sm font-semibold tracking-tight">{name}</p>
              <p className="truncate text-meta text-muted-foreground">{email}</p>
              <p className="mt-2 inline-flex rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset">
                {roleLabel} account
              </p>
            </div>
            <Menu.Separator className="-mx-1.5 my-1 h-px bg-border" />
            <Menu.Item
              closeOnClick={false}
              disabled={signingOut}
              onClick={() =>
                startSignOut(async () => {
                  try {
                    await signOutAction()
                    window.location.replace(LOGIN_PATH)
                  } catch {
                    toast.error("Couldn't sign out. Check your connection and try again.")
                  }
                })
              }
              className="flex h-9 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-disabled:opacity-60"
            >
              {signingOut ? (
                <Spinner className="size-4" />
              ) : (
                <LogOutIcon className="size-4" aria-hidden />
              )}
              {signingOut ? "Signing out…" : "Sign out"}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
