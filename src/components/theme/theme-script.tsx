import { DARK_MEDIA_QUERY, THEME_STORAGE_KEY } from "./theme-config"

/**
 * Runs synchronously while the browser parses <head>, before first paint, so the
 * saved theme is applied with no flash. Rendered by the root layout (a Server
 * Component), which keeps the page statically prerenderable.
 *
 * When a CSP is added, allow this script by hash or nonce.
 */
const script = `(function(){try{var p=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});var d=p==="dark"||(p!=="light"&&window.matchMedia(${JSON.stringify(
  DARK_MEDIA_QUERY,
)}).matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: script }} />
}
