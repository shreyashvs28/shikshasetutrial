import { toNextJsHandler } from "better-auth/next-js"

import { auth } from "@/server/auth"

// Better Auth's endpoints (sign-in, sign-up, password reset, 2FA, sessions).
// Rate limits, CSRF/origin checks and input validation run inside the handler.
export const { GET, POST } = toNextJsHandler(auth)
