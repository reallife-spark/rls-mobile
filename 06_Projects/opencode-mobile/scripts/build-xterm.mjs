// Regenerate the offline xterm bundle used by the cockpit terminal WebView.
// The app never imports xterm at runtime; it ships this generated string.
import { build } from "esbuild"
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const require = createRequire(import.meta.url)

const result = await build({
  stdin: {
    contents: 'import { Terminal } from "@xterm/xterm"; import { FitAddon } from "@xterm/addon-fit"; window.Xterm = { Terminal, FitAddon };',
    resolveDir: root,
    sourcefile: "xterm-entry.js",
  },
  bundle: true,
  minify: true,
  format: "iife",
  target: ["es2019"],
  write: false,
  legalComments: "none",
})
const js = result.outputFiles[0].text
const css = readFileSync(require.resolve("@xterm/xterm/css/xterm.css"), "utf8")
const pkg = JSON.parse(readFileSync(join(root, "node_modules/@xterm/xterm/package.json"), "utf8"))

const out = `// Generated from @xterm/xterm ${pkg.version} (MIT) and @xterm/addon-fit (MIT)\n// with esbuild; see scripts/build-xterm.mjs. Do not hand-edit.\nexport const XTERM_JS = ${JSON.stringify(js)}\nexport const XTERM_CSS = ${JSON.stringify(css)}\n`
writeFileSync(join(root, "src/lib/cockpit/xterm-bundle.ts"), out)
console.log(`wrote src/lib/cockpit/xterm-bundle.ts (${js.length} js, ${css.length} css)`)
