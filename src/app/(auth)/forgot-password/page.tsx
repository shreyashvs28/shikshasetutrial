import type { Metadata } from "next"
import Link from "next/link"

import { AuthHeading } from "@/components/auth/auth-showcase"
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form"

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false },
}

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading
        title="Forgot your password?"
        description="Enter the email you sign in with. We’ll send you a link to choose a new password."
      />
      <ForgotPasswordForm />
      <p className="mt-8 border-t border-border pt-6 text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link
          href="/login"
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Sign in
        </Link>
      </p>
    </>
  )
}
