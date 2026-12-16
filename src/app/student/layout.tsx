import { AppShell } from "@/components/layout/app-shell"

/** Notifications live under the header bell (see AppShell), not a tab. */
export default function StudentLayout({ children }: LayoutProps<"/student">) {
  return (
    <AppShell
      role="STUDENT"
      nav={[
        { href: "/student", label: "Overview", exact: true },
        { href: "/student/coupons", label: "Coupons" },
        { href: "/student/referrals", label: "Referrals" },
        { href: "/student/wallet", label: "Wallet" },
        { href: "/classes", label: "Find classes" },
      ]}
    >
      {children}
    </AppShell>
  )
}
