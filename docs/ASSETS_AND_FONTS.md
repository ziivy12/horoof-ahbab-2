# Static assets and fonts

Included: `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`, `public/manifest.webmanifest`, `public/sw.js`, and original text-only font licence notices in `public/licenses/`.

**Font binary files are intentionally not included.** The initial source used bundled `public/cairo-arabic.woff2`, `public/arabic.ttf`, and `public/lalezar.ttf`. This handoff's `src/game/styles.css` was adjusted to import Cairo from the public Google Fonts stylesheet rather than reference missing bundled assets, and the old local preload was removed from `src/pages/index.astro`.

Claude should verify font loading and Arabic readability, choose a privacy/performance-appropriate delivery mode, and obtain any font binaries only through authorized/licensed channels. Licenses/attribution should be preserved. If the design requires original local font assets, source them independently and ensure the new CSS matches actual file names. Do not treat the missing font binaries as lost application code.
