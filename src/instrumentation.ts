import type { Instrumentation } from "next"

/**
 * Uncaught server errors (pages, route handlers, server actions, the proxy) go to the
 * error reporter (src/server/monitoring.ts). Only the path, method and route are sent:
 * never headers, cookies or the query string.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { reportError, safePath } = await import("./server/monitoring")
  await reportError(error, {
    source: "request",
    method: request.method,
    path: safePath(request.path),
    route: context.routePath,
    routeType: context.routeType,
    ...("renderSource" in context ? { renderSource: context.renderSource } : {}),
  })
}
