import { Suspense } from "react"

import { AppShell } from "@/components/layout/app-shell"
import {
  FailedEmailsBadge,
  OpenDisputesBadge,
  OpenFraudFlagsBadge,
  PayoutRequestsBadge,
  PendingClassesBadge,
} from "@/components/layout/nav-badges"

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <AppShell
      role="ADMIN"
      sidebar
      nav={[
        { href: "/admin", label: "Overview", exact: true },
        {
          href: "/admin/classes",
          label: "Classes",
          badge: (
            <Suspense fallback={null}>
              <PendingClassesBadge />
            </Suspense>
          ),
        },
        { href: "/admin/enrollments", label: "Enrollments" },
        {
          href: "/admin/fraud",
          label: "Fraud queue",
          badge: (
            <Suspense fallback={null}>
              <OpenFraudFlagsBadge />
            </Suspense>
          ),
        },
        {
          href: "/admin/disputes",
          label: "Disputes",
          badge: (
            <Suspense fallback={null}>
              <OpenDisputesBadge />
            </Suspense>
          ),
        },
        {
          href: "/admin/payouts",
          label: "Payouts",
          badge: (
            <Suspense fallback={null}>
              <PayoutRequestsBadge />
            </Suspense>
          ),
        },
        {
          href: "/admin/emails",
          label: "Emails",
          badge: (
            <Suspense fallback={null}>
              <FailedEmailsBadge />
            </Suspense>
          ),
        },
        { href: "/admin/reports", label: "Reports" },
        { href: "/admin/analytics", label: "Analytics" },
        { href: "/admin/audit", label: "Audit log" },
        { href: "/admin/class-accounts", label: "Class accounts" },
        { href: "/admin/security", label: "Security" },
      ]}
    >
      {children}
    </AppShell>
  )
}
