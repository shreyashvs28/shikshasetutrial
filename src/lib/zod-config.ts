import { z } from "zod"

/**
 * Zod can compile object validators with `new Function` for speed, after probing whether
 * that's allowed. The app's Content Security Policy doesn't allow eval, so in the
 * browser the probe fails (harmlessly) but is reported as a CSP violation. Turning
 * compilation off skips the probe; validation is the same, just not compiled.
 *
 * Imported for its side effect by every module that defines schemas the browser uses.
 */
z.config({ jitless: true })
