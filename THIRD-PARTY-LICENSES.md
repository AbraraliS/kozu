# Third-party licences

Kozu itself, every version, is licensed under the GNU AGPL 3.0 only (see `LICENSE` and `NOTICE`). It is built on the
open-source libraries below, each under its own licence; full texts are in each package under
`app/node_modules` or in the library's own repository.

## JavaScript libraries (app)

| Package | Version | Licence |
| --- | --- | --- |
| @expo-google-fonts/inter | 0.4.2 | MIT AND OFL-1.1 |
| @noble/ciphers | 2.4.0 | MIT |
| @noble/hashes | 2.4.0 | MIT |
| @react-native-ml-kit/text-recognition | 2.0.0 | MIT |
| bwip-js | 4.11.4 | MIT |
| expo | 58.1.1 | MIT |
| expo-blur | 58.0.6 | MIT |
| expo-build-properties | 58.0.12 | MIT |
| expo-camera | 58.0.14 | MIT |
| expo-clipboard | 58.0.4 | MIT |
| expo-constants | 58.0.16 | MIT |
| expo-crypto | 58.0.9 | MIT |
| expo-dev-client | 58.0.22 | MIT |
| expo-document-picker | 58.0.5 | MIT |
| expo-file-system | 58.0.16 | MIT |
| expo-font | 58.0.12 | MIT |
| expo-haptics | 58.0.8 | MIT |
| expo-image | 58.0.19 | MIT |
| expo-image-manipulator | 58.0.16 | MIT |
| expo-image-picker | 58.0.10 | MIT |
| expo-linear-gradient | 58.0.4 | MIT |
| expo-linking | 58.0.17 | MIT |
| expo-local-authentication | 58.0.3 | MIT |
| expo-notifications | 58.1.11 | MIT |
| expo-print | 58.0.9 | MIT |
| expo-router | 58.0.34 | MIT |
| expo-screen-capture | 58.0.6 | MIT |
| expo-secure-store | 58.0.3 | MIT |
| expo-sharing | 58.0.24 | MIT |
| expo-speech-recognition | 58.1.2 | MIT |
| expo-splash-screen | 58.0.15 | MIT |
| expo-sqlite | 58.0.18 | MIT |
| expo-status-bar | 58.0.5 | MIT |
| expo-system-ui | 58.0.7 | MIT |
| mrz | 5.0.2 | MIT |
| pako | 3.0.3 | (MIT AND Zlib) |
| phosphor-react-native | 3.0.6 | MIT |
| react | 19.3.0 | MIT |
| react-native | 0.88.1 | MIT |
| react-native-document-scanner-plugin | 2.0.4 | MIT |
| react-native-gesture-handler | 3.3.0 | MIT |
| react-native-keyboard-controller | 1.22.7 | MIT |
| react-native-pager-view | 9.0.7 | MIT |
| react-native-reanimated | 4.7.1 | MIT |
| react-native-safe-area-context | 5.11.1 | MIT |
| react-native-screens | 4.30.1 | MIT |
| react-native-svg | 15.16.0 | MIT |
| react-native-tab-view | 4.3.5 | MIT |
| react-native-worklets | 0.13.0 | MIT |
| zustand | 5.1.0 | MIT |

Ideas, no code copied: the app's liquid-glass surfaces (`app/src/ui/Glass.tsx`) follow the look of Liquid Glass UI
(https://github.com/bilalgursen/liquid-glass, MIT, Copyright (c) 2026 Bilal Abdullah Gürşen), redrawn for
React Native with expo-blur. The block editor and the budget follow ideas from AFFiNE (MIT/AGPL editions) and
Actual Budget (MIT); no code from either is in Kozu.

## Copied design code (app)

- Glassy UI (https://glassyui.com, https://github.com/alexburlis/glassyui), MIT licence: glass edges, shadows and small elements in `app/src/ui`. Full notice: app/src/vendor/GLASSYUI-LICENSE.

## Card bills (app)

- CardDocket (https://github.com/kartikpuri95/carddocket), MIT licence: the statement layouts, password forms, merchant names, UPI ID forms and payment rules in `app/src/lib/cardbill.ts`, `shops.ts`, `bills.ts`, `billsms.ts` and `mail.ts` (searches and alert layouts) are rewritten from it. How letters become lines in `app/src/lib/pdf.ts` follows pdfplumber (https://github.com/jsvine/pdfplumber, MIT, Copyright (c) 2015 Jeremy Singer-Vine). CardDocket's notice:

```
MIT License

Copyright (c) 2026 krtk.dev

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Native Android libraries

| Library | Licence | Used for |
| --- | --- | --- |
| EMV-NFC-Paycard-Enrollment (com.github.devnied.emvnfccard) | Apache-2.0 | Reading a contactless bank card by NFC |
| Bouncy Castle (org.bouncycastle:bcprov-jdk18on) | MIT-style (Bouncy Castle Licence) | Argon2id key derivation |
| Inter typeface (@expo-google-fonts/inter) | SIL Open Font License 1.1 | App font |
| Phosphor Icons (phosphor-react-native) | MIT | Icons |

## Closed-source components

Kosh uses Google ML Kit (text recognition, document scanner) through Google Play services. These are
free to use under Google's terms but are not open source.

## Website and web app

- Liquid Glass UI (https://github.com/bilalgursen/liquid-glass), MIT licence: glass components and patterns used on the Kozu website. Full notice: site/credits/index.html.
