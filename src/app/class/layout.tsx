import { AppShell } from "@/components/layout/app-shell"

export default function ClassLayout({ children }: LayoutProps<"/class">) {
  return (
    <AppShell
      role="CLASS"
      nav={[
        { href: "/class", label: "Leads", exact: true },
        { href: "/class/verify", label: "Verify a coupon" },
        { href: "/class/analytics", label: "Analytics", ownerOnly: true },
        { href: "/class/commission", label: "Commission", ownerOnly: true },
      ]}
    >
      {children}
    </AppShell>
  )
}
