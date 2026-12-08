# Kozu website

Website for the Kozu Android app. The homepage preview follows Kozu’s Today, Khata, Wallet and Notes screens using fictional data. The guide, privacy, and download pages are static HTML. The playground uses its own sample state and discards it on reload.

```sh
npm install
npm run dev
npm run build
npm run preview
```

Run these commands from this folder. Vite builds the static site into `dist/`. The download buttons (Liquid Glass Action Button) request the latest public GitHub release and start the matching signed APK when present; the download page also lists its date, size, SHA-256, notes and earlier releases. The ordinary GitHub release link works while the request is loading or unavailable.

## Liquid Glass playground

The design follows the [Liquid Glass](https://github.com/bilalgursen/liquid-glass) site’s centered display type, framed sections, navigation dock and neutral demo stages. The unmodified upstream source and MIT license live in `src/liquid-glass/`. Tailwind CSS and UI SDK provide the styles and accessible control behavior expected by the upstream components.

| Scenario | Components |
| --- | --- |
| Draft and review | Button, Input, Select, Card, Checkbox, Slide to Confirm |
| Browse a khata | Tabs, Switch, Slider, Search, Button Group, Dropdown Menu, Popover |
| Vault and report | Menu, Dialog, Accordion, Action Button, Toaster, Sweep |

The report uses the upstream Action Button’s pending and success stages. Its gold Sweep reveals the report summary. The reduced-motion and WebGL fallbacks come from the upstream components.

## Hosting and discovery

Set `KOZU_SITE_URL` to the final HTTPS URL when building for a host. The build uses its path as the Vite base and generates canonical links, share metadata, `robots.txt`, and an XML sitemap. The homepage includes structured app information and its visible questions. The build verifies the generated paths, metadata, and GitHub APK fallback.

For GitHub Pages, set **Settings → Pages → Source** to **GitHub Actions**. The repository’s **Kozu website** workflow builds with the Pages URL and uploads only `site/dist`. It runs on website changes to `main` or on manual dispatch. For a project site under `/kozu/`, submit that site’s `sitemap.xml` directly in Search Console. The host’s root controls crawler-level `robots.txt`.

The Kozu icon comes from the Android app. Manrope is bundled locally with its OFL license.
