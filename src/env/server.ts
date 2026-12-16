import "server-only"

import { parseEnv, serverEnvSchema } from "./schema"

/**
 * Validated server-side environment. Importing this module throws a readable
 * error listing every missing or malformed variable, so misconfiguration fails
 * at startup instead of deep inside a request.
 */
export const env = parseEnv(serverEnvSchema, process.env, "server")
