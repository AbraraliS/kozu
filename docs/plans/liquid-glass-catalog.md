# Liquid Glass component catalog for Kozu

This catalog extends [December research §2](research-2026-12.md#2-liquid-glass-reference). The main source is the MIT copy under [site/src/liquid-glass](../../site/src/liquid-glass), first tracked in Kozu commit `97764e1`. Paths in the upstream catalog are relative to that directory. The published registry adds `glass-counter.tsx`, `glass-date-reel.tsx` and the `index.ts` convenience exports. Those entries use upstream source. The registry has a dialog and alert dialog. Kozu’s bottom-sheet recipe below is an adaptation of those surfaces. Retain the upstream copyright and MIT notice when copying source. [Repository](https://github.com/bilalgursen/liquid-glass) · [Registry inventory](https://liquidglass.onemorethink.dev/r/liquid-glass.json) · [Local MIT notice](../../site/src/liquid-glass/LICENSE)

Numbers in the catalog come from the named source unless marked **inferred**. Tailwind utility dimensions are resolved at a 16 px root and the default Tailwind v4 spacing scale. Shader units depend on control geometry and device scale. Gaussian sigma, mip levels, native blur intensity and fill alpha are separate controls. CSS fallbacks and all Kozu implementation choices below are labeled separately.

## Shared material and tokens

| Source | Recipe |
| --- | --- |
| `glass-layer.tsx` · `GlassLayer` | Host supplies size and corners. A pill caps its radius at half the short side. Default clear tint is 60% white in light or 60% black in dark, with optional tint color. Tinted glass reads colors from the host, including state changes. Default Gaussian frost 0 px, mip levels 0.35 center and 2.2 rim, saturation 1, design-unit refraction 44 → 37, dispersion .12 and magnification 0. Optional inner border defaults to 1 px and alpha 0. Optional outline defaults to 1 px. Shadow base at rest → pressed is 0.066 → 0.12, softness 20.4 → 34 and offset 11 → 22 per 120-unit design height, before material strength and overrides. The shader adds an ambient lobe at 1.5× softness and 1.6× offset. |
| `engine.ts` · shader and uniform packing | Highlight is computed from sampled light and shape. At full strength the rim multiplier is 0.55, top reflection 0.30 plus base 0.02, inner shading 0.10, warm caustic 0.08 and Fresnel 0.02 with exponent 6. Rim width in the shader is `max(1.1 × device-pixel unit, scale) × rimWidth`, centered 1.8 widths inside the contour with 1.6 widths of smoothstep falloff. White on the lit side, mixed with reflected surroundings elsewhere. Directional weights are 0.9 right, 0.55 left and 0.2 down, with a Gaussian falloff on the right at 30 × scale. There is no single static gradient value for this highlight. |
| `glass-layer.tsx` · motion | Default swell uses press scale 1.08, hover scale 1.04, independent axis growth 0.08 capped at 6 px. Press spring 16/0.60, hover X 17/0.42 and Y 12/0.34. Hover can light and move the rim. Press swells the host and pulling can deform neighboring glass. Release/cancel unwinds those effects. Tap activation belongs to the host control. Optional single droplet rests with a 0.25-height gap, separating on 5/0.72 and merging on 13/0.70. Multiple buds use body 9/0.60, outward 10.8/0.75 and return 31.46/1. |
| `glass-layer.tsx` · helpers | `GlassStyles` installs styles. `GlassSwap` brings in whole content from +4 px and 3 px blur over 380 ms, or letters from 10 px blur over 400 ms at 10 ms intervals. Quick mode uses 250 ms with `cubic-bezier(.23,1,.32,1)`. Check stroke draws for 420 ms after 120 ms. Spinner turns in 800 ms. `GlassReveal` changes label space over 320 ms on `cubic-bezier(.4,0,.6,1)`. `followGlass` remeasures moving hosts. Reduced motion uses a 150 ms swap fade and a 1.6 s spinner opacity cycle, with no marquee or check drawing. |

### Light and dark color tokens

The following palette belongs to the canvas controls. Page surfaces, font family and brand colors are supplied by the host. The wrappers also use Tailwind neutral utilities and the component-specific values in this catalog. [Upstream screen layout guide](https://liquidglass.onemorethink.dev/docs/layout.md)

| Token in `controls/glass/tokens.ts` | Light | Dark |
| --- | --- | --- |
| Backdrop surface | `#dedfe2` | `#17181c` |
| Inactive track | `#c6c5c9` | `#34353b` |
| Accent and deep accent | `#3291FF`, `#02458f` | `#3291FF`, `#02458f` |
| Frost center and edge | `#f9fafc`, `#e2e4e9` | `#2a2c31`, `#1c1d21` |
| Text and muted text | `#1d1d1f`, `#6e6e75` | `#f5f5f7`, `#8d8d95` |
| Recessed well | black 5.5% | white 6% |

`controls/shared.ts` sets a 2 px `#3291FF` focus outline with a 2 px offset. Wrapper colors include neutral-900 and white for primary ink, neutral-500 and neutral-400 for secondary tab ink, and white and neutral-700 for the resting tab highlight. Dialog action blue is `#0088ff` / `#0091ff`, destructive ink `#ff383c` / `#ff4245`. Input-error ink is `#A12D39` / `#FFA3AC`, fill `#CE2C3C1F` / `#FF5C6C29`.

### Type, spacing and corners

| Scale | Source values |
| --- | --- |
| Type | Canvas checkbox and switch descriptions 12 px, labels 13 px medium. Badge 12 px semibold, 1.0 line height, tracking −0.01 em. Tab labels 12/13/14 px semibold. Buttons 13/14/15/18 px across sizes. Fields 13/14/16 px at larger breakpoints and 16 px on phones. Popup rows 15 px medium. Accordion content 16 px. Dialog title 17/22 px semibold, body 15/20 px at 70% opacity. Date reel 18 px tabular. Numeric counters inherit size and use tabular figures. |
| Control heights | Button 32/40/48/64 px. Action Button 32/40/48. Tabs outer 36/40/48 and options 28/32/40. Input 32/40/48. Select and Search 48. Group body padding 2/4/4 px, items 28/32/40 px. Default Toast action 32 px. |
| Spacing | Tabs 4 px inset and 4 px gap. Menu 6 px inset, rows 14 px horizontal padding and 10 px gap. Dialog gap 16 px, actions 10 px apart. Layout guide starts with 8 px between controls, 12 px between rows and panels, and 16 px panel padding. Separate independent glass buttons by 8 px or more. |
| Corners | Full pills for buttons, tab rails and thumb tracks. Date band 12 px, menu row 16 px, select list 18 px, toast 22 px, menu and select shell 24 px, popover 26 px, Card and accordion pill 28 px, dialog 38 px. Button Group vertical 16/20/24 px. |

## Component catalog

Pairs written as `ω/ζ` are angular frequency in rad/s and damping ratio. Components that inherit Layer, Popup or Card optics use the referenced recipe, including its lighting and shadow, unless the entry lists overrides.

### Buttons, highlights and cards

| Component and source | Visual recipe | Motion and interaction |
| --- | --- | --- |
| `GlassButton` · `glass-button.tsx` | Clear Layer by default. Pill; horizontal pads 16/20/24/32 px, gaps 6/8/8/10 px, icons 14/16/18/20 px. CSS fallback 1 px black 10% / white 15% border, white 60% / white 10% fill, Tailwind 12 px backdrop blur and small shadow. Tinted uses host classes. | Shared press and hover. Pointer release or keyboard activation uses button semantics. `asChild` supports a link or supplied control. Disabled does not activate. Label/icon swaps use `GlassSwap`. |
| `GlassActionButton` · `glass-action-button.tsx` | Clear or tinted Layer, with same CSS fallback as Button. The droplet is 32/40/48 px round. Detached slots 52/65/78 px, merged slots 30/36/42 px. Icon shifts inward 3 px when merged. Label width, droplet slot and icon translation transition over 300 ms on `cubic-bezier(.2,.8,.2,1)`. Text mask feathers 8 px at the ends. | Idle arrow separates, melts at press and remains merged through pending and success. One async action executes. Pending shows the spinner; success draws the check and pulses. Error returns to an actionable idle state. Label rise or per-letter time 250 ms, 10 ms per-letter stagger; check complete at 540 ms, with a further 600 ms success hold after the content timing. Reset is explicit or via `resetAfter` (default 0). Optional Sweep coordinates a page change. |
| `GlassButtonGroup` + Item/Separator/Text · `glass-button-group.tsx` | One shared Layer, horizontal pill or vertical radius 16/20/24 px. Default tinted is white with neutral-900 ink. Clear CSS fallback matches Button. Item px 12/14/18; separators 14/16/20 px tall in a row. Stacked shadow offset and softness each ×0.35. | Press or hover any item swells the shared body, while actions have separate hit tests and a toolbar can move focus between items. Optional reveal opens space for a label in 320 ms; touch holds the revealed word for 1,200 ms after release. Separators and text are static. |
| `GlassBadge` · `glass-badge.tsx` | 64 × 22 px pill, `#3291FF`, white type, optional dot. Backdrop overlay tint 82%, bevel 33.6 design units, refraction `22 × .9`, magnification .10, dispersion .12, mip 0/2.2, shadow 0.10, softness `30 × .9`, offset `12 × .9`. CSS marquee mask ramps through 18% and 82%. | Read-only. Text flows at the `speed=.4` default (loops per second), with hover rate ×3.5 and acceleration tuning 1.6. Reduced motion shows the static label. |
| `GlassCard` · `glass-card.tsx` | Radius 28 px. Light white 85%, dark `#282828` 62%, blur 3 px and saturate 1.5. No light-mode rim line. Dark has 0.95 px white at 45% and 0.1 px black outline at 17%. Radial edge pull 6.5% with bend depth 0.7 and curve 12, frost mix/edge 1/1. Dispersion, magnification, shader light and shadow all zero. CSS shadow `0 16.5px 36px rgba(0,0,0,.08), 0 26.4px 55.9px rgba(0,0,0,.08)`. | Static content pane. Swell disabled. Optional live backdrop repaint follows what passes behind it; nested controls own input. |

### Tabs and lens

- **`GlassTabs` (`glass-tabs.tsx`).** Rail black 5% / white 8%, 4 px padding and gap. Selected fill white / neutral-700. Semibold options have heights 28/32/40 px, horizontals 12/14/16 px, icons 14/16/16 px. Ink transition 200 ms, suppressed while the lens draws. Tap chooses through the segmented control. Arrow keys move selection with one tab stop, and a named group submits the selected value.
- **`GlassLens` (`glass-lens.tsx`).** Takes measured option geometry including radius. At full travel grows 12% wider and 35% taller. Mip center 4 → 0.35, rim 4 → 2.2. Active magnification and dispersion 0.12 each. Refraction `lerp(6,37,p) × 0.9 × lerp(.06,1,p)` in its 80-unit option coordinate system. Bevel 33.6 → 55.8 design units, clamped to the corner shape. Opacity-related shadow 0.066 → 0.12 before strength, softness 18.36 → 30.6, offset 9.9 → 19.8. Dynamic rim light follows the shared shader. There is no extra fixed border.
- **Lens interaction.** Holding the selected option opens the lens on press 16/0.60. Holding another option for 100 ms buds a clear lens under the finger, and moving at least 4 px can start it sooner. Its center follows a clamped finger on 40/0.999. The old pill fades over 140 ms when a separate lens appears. A drag commits the nearest option on release and the lens travels on 14/0.75. Within 6% of a target option’s width, the lens starts frosting back toward rest. The flat highlight returns after settling. Cancellation or a press without a subsequent selection retracts the bud, with an 80 ms grace window after release. Keyboard and reduced-motion selection use the flat highlight.

### Popup, menu, select and dialog

**`GlassPopup` (`glass-popup.tsx`, `engine.ts`).** `useGlassPopup`, `GlassPopupAnchor`, `GlassPopupSurface`, `GlassPopupText` and `spellLabel` are building blocks. The anchor begins with Layer optics. The open surface uses white or black 60%, Gaussian 10.25 px, frost mix .89, frost edge 1.15, saturation 1.5, bend depth 0.7 and curve 12. Its 0.3 px line is black 8% / white 79%. Casting uses CSS black shadows `0 20px 48px / .105` and `0 3px 10px / .045` in light, `0 22px 55px / .34` in dark. The CSS-only path uses white or `#171717` at 86%, a 1 px black 10% / white 14% border and 16 px backdrop blur. Fallback list opacity transitions in 160 ms. `GlassPopupText` returns from 10 px blur at 400 ms per letter with 10 ms stagger at default tempo.

| Popup mode | Motion from `engine.ts` and `glass-popup.tsx` |
| --- | --- |
| Grow | Root grows from the anchor toward the placed panel. Open period 0.94 s (ζ .82), close period .56 s (ζ .90). Source comments estimate settling around 590/420 ms. Lead and cross exponents 1.6 and 1.4; corner radius stays at least .34× the shorter side through progress .35 and reaches target radius at .80. Anchor label fades over .02–.30 from 0 to 3 px blur. Contents appear .40–.90 from 6 px blur and close in 120 ms. Quick periods .40/.27 s. |
| Stretch | Takes shape on 11/1; reverses on 26/.70. Neck detaches at .10, then uses snap 5.6/1, attach 28/1, let-go 16/1. Main bridge softness 50 px, pulls 11 px, anchor sag 6 px. Small bridge softness 14 px. Items begin at .85 progress, then 60 ms stagger, 220 ms fade and 6 px rise. Quick pace ×2.12 open and ×1.12 close. |
| Morph | Grows over the anchor on 30/1 main, 16/.58 cross and 12/1 calm/corners. Delays growth 100 ms and brings the surface down from 60 px above on 9/1 after 200 ms. Corners start resolving at .30. Label gone at .02; focus blur 5.5 px, content full at .75. Soft close 14/1 with a 120 ms content fade. Quick pace ×3.4 open and ×2.08 close. |

| Wrapper and source | Geometry and behavior |
| --- | --- |
| `GlassMenu` · `glass-menu.tsx` | Grow. Trigger 48 px pill, panel radius 24 px and min width 176 px. Default bottom/start with 8 px offset. Rows 40 px, radius 16 px, highlighted fill current ink 10%, 16 px icons. Supports item, checkbox, radio, group, label, shortcut and separator. Submenu shares the grow recipe with 14 px side and −6 px align offsets. Press opens; navigation highlights; selection runs the item or updates its checked value with popup return handled by UI SDK. Escape/outside dismiss with focus behavior supplied by UI SDK. |
| `GlassDropdownMenu` · `glass-dropdown-menu.tsx` | 40 px trigger, same panel and rows as Menu. Default stretch below, centered, 12 px offset; `over` selects morph and default offset 0. Separator 1 px current ink 15%. Press opens, choose an action or dismiss. Can anchor a whole Button Group. |
| `GlassSelect` · `glass-select.tsx` | Width 256 px by default, trigger 48 px with 20/16 px leading/trailing pads, 16 px chevron at 60%; stretch to a matched-width panel 12 px away. Shell radius 24 px; scrolling list radius 18 px and max height 288 px. Rows 40 px and radius 16 px; selected semibold, highlight black 8% / white 12%. Press/keyboard opens, navigate or scroll, choose a value and close. UI SDK retains form semantics. |
| `GlassPopover` · `glass-popover.tsx` | Morph. 48 px trigger, 288 px panel max viewport minus 16 px, radius 26, padding 16, gap 12. Defaults centered over anchor, bottom side and zero offset. Press opens a small interactive surface. Close action, outside interaction or Escape dismiss according to UI SDK. Quiet/solid close button is a 40 px pill, press .97 over 150 ms. |
| `GlassDialog` / alert mode · `glass-dialog.tsx` | Centered pane, radius 38, width 448 or 320 px capped at viewport minus 32 px. Insets 22 px sides, 23 top, 14 bottom. Card radial optics with Popup-like .3 px rim and frost .89/1.15; retains saturation 1.5 and Card shadows, adds `0 28px 70px rgba(0,0,0,.16)`. Tint 60%, blur 10.25, dim black 30%. Actions are 48 px pills, quiet ink fill 10% → 15% hover, .97 press over 150 ms. Open alpha 200 ms, scale .92 → 1 with a sampled 600 ms curve peaking at about 1.0075 actual scale. Exit alpha/scale 150 ms to .97. Dim fades 200/150 ms. Normal/alert primitives manage focus; Escape or Command-period requests dismissal. Close and footer actions retain their button semantics; no drag. |


### Fields, forms and disclosure

**`GlassInput` and `GlassSearch` material.** In `glass-input.tsx` and `glass-search.tsx`, clear tint is 74%, blur 3.5 px, saturation 2. Edge outline is black 13% at 0.85 px. Shared Layer multipliers are rim .75, inner shading/reflection/caustic/mirror .25, shadow 1.74, softness 4.17 and vertical offset 1.82, with a flush shadow. Their first-paint CSS is white 70% / neutral-900 70%, black 10% / white 15% 1 px border, 12 px backdrop blur and small shadow.

| Component | Geometry, motion and interaction |
| --- | --- |
| `GlassInput` | Pill, heights 32/40/48 px, pads 12/16/18, icons 14/16/18. Native browser input owns editing/focus/form behavior. With clear enabled and a value, a round clear button separates from the end, costing 1.25× the field height before text-space adjustment. Pressing clear restores focus and merges it. Label space changes over 300 ms; icon arrives after 150 ms over 300 ms, from .4 scale and 6 px blur on its hidden side. Clear works by keyboard as well. Field press does not require drag. Validation shake steps `[0,-2,2,-2,2,0]` over 200 ms at `cubic-bezier(.42,0,1,1)`. |
| `GlassInputError` | Pill with 14×6 px padding, 14/20 px type, tracking .02 em and 3 px backdrop blur. Colors in token table. Entry starts 20 px lower, .90 scale, 4 px blur on bounce .20 and visual duration .20 s; the source derives ω `2π/.24` and ζ .8. Default dwell 2,000 ms. Out to −20 px, 1.4 and 12 px blur over 300 ms at `cubic-bezier(0,0,.58,1)`. New validation state controls appearance. |
| `GlassSearch` | Height 48 px and radius 24. Up to four 48 px layer droplets 8 px apart, field retains at least 120 px. Empty field reveals the layer choices after default 2,000 ms; clicking one scopes results. Typing melts the droplets, waits 91 ms when they were out, and opens grouped results in the same field. Results can be static or async, with keyboard or pointer selection. Optional completion and a clear action follow input semantics. Default height springs `{mass:7, stiffness:586, damping:132}` open and `{mass:4, stiffness:307, damping:132}` close. Quick configs `{mass:1, stiffness:545, damping:47}` and `{mass:1, stiffness:841, damping:58}`. Text room 500/248 ms default or 250/200 quick. Droplet icons appear over travel .70–.99 from .4 scale and 7 px blur. Long placeholder scrolls at 44 px/s with 40 px copy gap and 14 px gradient feather. Optional entry .149 s from 1.1 scale, 4 px blur, bezier `.2,.9,.3,1.12`. |
| `GlassAccordion` + List/Item/Trigger/Content/Previous/Next/Close · `glass-accordion.tsx` | Pills grow from 56 px tall/radius 28 into a panel up to 400 px or container minus 80, with 28 px padding, 12 px gap and 16 px type. Pills use the shared 60% tint / 10.25 px blur recipe when expanded. Tiles have 18 px outer corners, px 24 and 10 px gaps around open tiles, closed seams overlap 1 px. Radial pane uses the Popup rim and saturation, with dispersion, light and shader shadow zero. CSS shadow `0 1px 2px rgba(0,0,0,.05)`. Fallback CSS uses 1 px black/white 8% rim. Press toggles; previous/next/close step through panels. Pill geometry 450 ms each way on `cubic-bezier(.645,.045,.355,1)`, quick 300/250. Body enters after 150 ms over 400 ms from 16 px down, leaves over 150 ms; quick 100 ms delay/200 ms entry/120 ms exit. Tiles spring with stiffness 300, damping 20 or 35 (`bounce`), quick 545 and 35 or 47. Tile answer fades from 2 px content blur over 300 ms and chevron turns over 200 ms. |

### Canvas switches, checkbox and sliders

`controls/glass/physics.ts` supplies the common thumb optics. Base design-unit values are refraction 37, rest refraction 6, bevel 62, radius 126 clamped to shape, dispersion .12, magnification 0, mip center .35, edge 2.2, fully frosted mip 4, rim .55, top reflection .30, inner shade .10, caustic .08, and shadow .12/34 softness/22 offset. Resting frost damps refraction, lighting and shadow. The controls scale lengths to their design geometry with `scaleOptics`. There is no separate CSS border or fixed gradient rim. Canvas track painting and glass passes live in `controls/glass/draw.ts`, `runtime.ts` and `useGlassCanvas.ts`. `controls/Icon.tsx` supplies a small set of local line icons for control ends, using a 24-unit viewBox, default size 15 px and stroke 2. `controls/shared.ts` holds theme, focus and state helpers.

| Component and source | Visual recipe | Motion and interaction |
| --- | --- | --- |
| `Switch` · `controls/Switch.tsx` | Track 137×60, thumb 81×51 and inset 4.5 design units. Scale by actual height /60 using 22/28/36 px. At md the track is 63.93×28 px and the thumb 37.8×23.8 px. Pill radius half height. Track blends the theme track into accent; resting thumb frost gradient uses `#ffffff` and `#e9ebef` in both themes. On press or travel, thumb expands ×1.55 with refraction 26. Disabled opacity .40. | Drag follows 40/1; landing 15/.70 by default. Thumb morph 16/.60, also active during travel beyond .08 of the normalized position. Tap toggles on release. Drag goes where the finger leaves it relative to midpoint, or follows the flick direction above .11 px/ms, using an 80 ms trail window. UI SDK supplies switch, label, keyboard and form semantics. |
| `Checkbox` · `controls/Checkbox.tsx` | 18/22/28 px box, radius .30× size or .50 for circle. Well and checked accent from tokens. Cap is 1.2× box at rest and swells another 1.18× when held, with rest refraction .55× scaled full bend and zero resting frost. Mark drawn under the cap. Disabled .40. | Fill/check 18/1, cap 16/.60. Pointer down grows it, release/leave/cancel relaxes it. Checkbox activation or associated label toggles state. UI SDK owns keyboard, accessibility and form submission. No drag-to-select. |
| `RangeSlider` · `controls/RangeSlider.tsx` | Track 32 design units or 8/12/18/26 px by size. Pill 132×68 rest and 245×120 pressed, scaled by track height /32. At md this gives 49.5×25.5 → 91.875×45 px. Same white frost colors as Switch. Defaults refraction 37, dispersion .12, magnification 0, rim .55. Initial press lead 22 design units with shape-aware endpoint inset. | Finger/value follows 30/1, press 16/.60. Velocity stretch capped ±.04, Y compressed by .45× the magnitude, with smoothing `dt × 18`. Press outside the thumb jumps to track position; drag is relative, quantizes to `step` and clamps. Release returns to frosted pill. Cancel restores the starting value if the browser took the gesture before movement passed 3 px. UI SDK supplies thumb accessibility, keyboard and form value. |
| `GlassSlideToConfirm` · `glass-slide-to-confirm.tsx` | Host 40/48/56/96 px, round thumb 32/40/48/88 px, inset 4. Rest track black 6% / white 10%, blue `#3291FF` with white ink for progress. White thumb fallback shadows `0 1px 2px rgba(0,0,0,.14), 0 3px 8px rgba(0,0,0,.12)`. Lens is white at rest, takes fill color on success. Trailing mark glow 5 px at white 35%. | Drag 40/.999, settle 14/.75 or return home 22/.75, press 16/.60. Swell +.12, velocity stretch up to .20 width and .12 height, tail 17/.8 and membrane 24/.32. Reaching end confirms immediately, release needs .90 progress or forward .60 px/ms from halfway (80 ms window). Earlier release springs home. Drag starts within 10 px of the thumb bounds. Keyboard arrows step by tenths, Page Up/Down by quarters, End confirms, Home resets. Hold Space or Enter for .9 s. Hint repeats after 4,200 ms; shimmer lasts 2 s. On confirm track draws in on 13.4/1, with spinner at .60 of collapse and success check morph 20/1. Success sticks unless a reset is set, and failure reopens for retry. |

### Notifications, numeric reels and page effects

- **`GlassToaster` / `GlassToast` with Title, Description, Action and Close (`glass-toast.tsx`).** Radius 22, 16 px placement offset, top/end default, 12 px vertical and 16/12 px horizontal content insets. Uses radial Popup-like 60% tint and 10.25 px frost, 1.5 saturation, .30 px black 8% / white 79% rim, no shader light, shadow or dispersion. CSS shadow `0 10px 30px rgba(0,0,0,.1)`. Button 32 px, px 14, text 13, press .97 over 150 ms. Dismiss corner is 22 px, uses a .5 px ring and `0 2px 6px` shadow, foregrounded on hover, focus or touch-only devices. New toast is frontmost. Closed stack exposes 10 px per layer and subtracts .05 scale per index. Press pile to expand over 450 ms on `cubic-bezier(.22,1,.36,1)`. Header has 44 px controls and 10 px gap. Arrival starts at .8 scale, uses 16/.60 and 200 ms opacity; gather mode schedules a 500 ms lead-in. Leave grows to 1.03 and fades/softens to 10 px blur over 150 ms. Swipe tracks directly, then leaves in that direction on a 300 ms translate. Optional page gather leans in and releases a ripple. Haze uses four masked blur layers with peak 2 px and horizontal/upper ramps 143/120 px.
- **`GlassCounter` (`glass-counter.tsx`, upstream).** Plain tabular text, 1.2 em cell, 50° per digit, neighboring scales .7 and opacity .17, offsets .52 em. Rolling center .9 and .042 em blur; neighbor blur `max(.067em, .171em - 2.1px)`. Changed columns rotate 130 ms per step, staggered 90 ms. 100 ms anticipation pulls back to .94 and .125 em lift; 740 ms damped wave peaks 1.03. Retargets moving digits from current position, with optional direction following the value. Unchanged digits stay still. Screen readers get one formatted value; there is no press or drag handler. [Counter source](https://github.com/bilalgursen/liquid-glass/blob/main/src/components/liquid-glass/glass-counter.tsx)
- **`GlassDateReel` (`glass-date-reel.tsx`, upstream).** Shared flat 36 px band, 12 px radius, black 5% / white 10%, with sharp medium-weight 18 px tabular type across faded surrounding rows. Invalid ink `#FF3B30` / `#FF453A`. Wheels rotate 20° per row, radius 3.36 rows, perspective 4 radii, fade as cos¹·⁵. Press stops the current glide; drag 42 px per row with bounded end stretch of 3 rows and resistance .5. Tap an adjacent entry, flick with decay coefficient 3, or scroll at 60 px/row. Settle 17.5/1.04, external update 12.75/1.04, wheel 52.5/1.18. Intro staggers 70 ms with 360 ms reveal. Month/day/hour/minute wrap; year and AM/PM end. Pointer changes commit at rest, with keyboard, ISO form value and limits handled by the underlying date/time segments. [Date reel source](https://github.com/bilalgursen/liquid-glass/blob/main/src/components/liquid-glass/glass-date-reel.tsx)
- **Gather/lean and Sweep (`glass-gather.ts`, `glass-sweep.ts`).** Page transition effects exposed as functions. Gather uses a 420 px span, reach 1.15, 360 ms lean, 220 ms release, 1,100 ms run, 140 ms ramp, 16 px haze and 2 px color split. Sweep defaults to a wave from the top, with 1,700 ms run, 140 ms ramp, 900 ms ripple and 1,200 ms release parameters; supports a band, four edges or center, palette overrides and staged work/change callbacks. These constants are phases or parameters of their models, not additive transition durations. `pullPage` ties the effect to a slider gesture and `warmSweep` prepares capture. `glass-wave-model.ts` defines fronts, palettes and particles. `glass-wave-renderer.ts` paints the passes. `dom-snapshot.ts` paints allowed DOM into textures and `engine.ts` renders/refines the real lens. These files supply rendering and motion rather than separate clickable components. [Upstream effects documentation](https://liquidglass.onemorethink.dev/docs/sweep.md)


## Kozu adoption

### React Native spring conversion

Use physics-mode Reanimated `withSpring`. With `mass: 1`, `stiffness = ω²` and `damping = 2ζω`. Convert a source period with `ω = 2π/T`; periods in `engine.ts` are not animation durations. Source entries already specified as mass, stiffness and damping can carry all three through. Roundoffs below are to two decimal places where needed. Pass gesture velocity in the animated value’s units per second when carrying momentum. [Reanimated withSpring reference](https://docs.swmansion.com/react-native-reanimated/docs/animations/withSpring/)

| Use | Source ω / ζ | Reanimated config |
| --- | --- | --- |
| Glass press, lens lift, toast entry | 16 / .60 | `{mass:1, stiffness:256, damping:19.2}` |
| Pointer hover oscillation X / Y | 17 / .42 and 12 / .34 | `{mass:1, stiffness:289, damping:14.28}` / `{mass:1, stiffness:144, damping:8.16}` |
| Lens drag / release | 40 / .999 and 14 / .75 | `{mass:1, stiffness:1600, damping:79.92}` / `{mass:1, stiffness:196, damping:21}` |
| Menu grow open / close | 6.684 / .82 and 11.220 / .90 | `{mass:1, stiffness:44.68, damping:10.96}` / `{mass:1, stiffness:125.89, damping:20.2}` |
| Quick menu grow open / close | 15.708 / .82 and 23.271 / .90 | `{mass:1, stiffness:246.74, damping:25.76}` / `{mass:1, stiffness:541.54, damping:41.89}` |
| Select stretch open / close | 11 / 1 and 26 / .70 | `{mass:1, stiffness:121, damping:22}` / `{mass:1, stiffness:676, damping:36.4}` |
| Popover main / cross / close | 30 / 1, 16 / .58 and 14 / 1 | `{mass:1, stiffness:900, damping:60}` / `{mass:1, stiffness:256, damping:18.56}` / `{mass:1, stiffness:196, damping:28}` |
| Switch drag / finish | 40 / 1 and 15 / .70 | `{mass:1, stiffness:1600, damping:80}` / `{mass:1, stiffness:225, damping:21}` |
| Checkbox fill / range value | 18 / 1 and 30 / 1 | `{mass:1, stiffness:324, damping:36}` / `{mass:1, stiffness:900, damping:60}` |
| Slide-to-confirm reset | 22 / .75 | `{mass:1, stiffness:484, damping:33}` |
| Input error pill entry | 26.180 / .80 | `{mass:1, stiffness:685.39, damping:41.89}` |
| Date reel settle / set / wheel | 17.5 / 1.04, 12.75 / 1.04 and 52.5 / 1.18 | `{mass:1, stiffness:306.25, damping:36.4}` / `{mass:1, stiffness:162.56, damping:26.52}` / `{mass:1, stiffness:2756.25, damping:123.9}` |

### Android files and changes

All values in this table are **inferred Kozu port choices** unless explicitly sourced. Use dp for geometry and sp for type. Start with the measured references above while honoring Kozu’s existing actions, accessible targets, fonts and theme. Keep live blur confined to floating chrome.

| File and current entry point | Concrete port |
| --- | --- |
| [`app/src/ui/Glass.tsx`](../../app/src/ui/Glass.tsx), `Glass` / `GlassTarget` | Separate the external shadow and the rounded clipped tint/blur layers. Start with light shadows `0 3px 10px rgba(0,0,0,.045), 0 20px 48px rgba(0,0,0,.105)` and dark `0 22px 55px rgba(0,0,0,.34)`. Put opacity on the tint view alone. Live glass white .60 / black .60, static `#fff` .94 / `#26262a` .94 over a themed solid base as needed for contrast. Keep intensity 40/60 initially and compare against a patterned fixture on device. Build a clipped rim from a backplate gradient and an inset body, with `StyleSheet.hairlineWidth` separation. Suggested gradient white .55 light/.25 dark at top-left, white .08/.04 at 45%, black .12/white .18 at bottom-right. A second static white .12/.06 to transparent wash ends about 50% down. Preserve layout on the inner view and use pointer-inert decoration. For popup frost use the panel rim below. Glass off uses current theme surface. |
| [`app/src/app/index.tsx`](../../app/src/app/index.tsx), `Chrome` / `TabBar` | Keep 64 dp shell (radius 32), 4 dp inset, pager-driven resting position, TalkBack option labels, and page-keyed `BlurTargetView`. Use neutral white / `#404040` resting pill, keeping route color as an accent on selected content. Current pan updates the target only at a tab crossing. Store the finger center clamped to first/last slot centers on each pan frame with 40/.999. Track the nearest slot separately for haptics once per crossing. On end, commit once and settle with 14/.75. On cancel, settle to current pager selection. Use press 16/.60 to interpolate from 1 to 1.12 X and 1.35 Y and raise shadow. A 56 dp inner capsule would become 75.6 dp tall. Render the moving capsule in an unclipped sibling above the clipped shell and below the icons, with touch targets in their original positions. Fade to the resting pill only after landing. Reduced motion chooses directly. |
| [`app/src/app/index.tsx`](../../app/src/app/index.tsx), `QuickHold` / `QuickRow` and header | Apply a static Glass panel to a group of held options using radius 24, inset 6, row radius 16 and 48 dp hits. Keep long-press timing, slide-to-highlight and commit on release. Use menu grow geometry for a menu opened by a deliberate tap. Keep direct finger tracking for held options. Use Button Group layout for adjacent related header actions. |
| [`app/src/ui/kit.tsx`](../../app/src/ui/kit.tsx), `Press` | Add an opt-in glass profile on intended floating controls. Use the 16/.60 spring from 1 to 1.08 and back on press out/cancel. Apply transform to the decoration/inner view, with stable outer hit geometry. When mouse hover is available, support 1.04 with X/Y configs above. Row and repeated content actions can use tint-only feedback or their current press policy. |
| [`kit.tsx`](../../app/src/ui/kit.tsx), `Button` and `IconButton` | Use 48 dp pill for standard actions, 40 dp face with at least 44 dp hit area where compact. Text 15/14, horizontal inset 24/20, gap 8, icon 18/16. Use 44 or 48 dp circle for independent floating icon buttons with 16–18 dp icons and a label. Reserve clear glass for floating actions and tinted gold for primary actions. The `loading`, disabled, haptics, and test ID paths stay attached to the existing button. On an explicit async action, use Action Button’s 250 ms label swap and single pending state. |
| [`kit.tsx`](../../app/src/ui/kit.tsx), `Field` | Set a compact single-line pill to minHeight 48, radius 24, px 18 and 16 sp. Use `t.surface` on plain panels or an inferred frost-colored background with a .85 dp black 13% light rim and white 15% dark rim. Use accent focus outline with a stable border box. Keep multiline and big numerical entry dimensions, composition, selection, sync between local draft and controlled text, and secure eye control. For an optional search clear button, reserve a 48 dp slot and transition content space over 300 ms, keeping the cursor focused. A local field validation error may use 200 ms ±2 dp shake plus the error-pill entry spring. Static helper errors and reduced-motion changes can appear directly. |
| [`kit.tsx`](../../app/src/ui/kit.tsx), `Card`, `Row` and `Section` | For a stand-alone raised preview use radius 28, p16 or 20, light white .85 / dark `#282828` .62 when composed over a suitable backdrop, and Card shadows `0 16.5px 36px rgba(0,0,0,.08), 0 26.4px 55.9px rgba(0,0,0,.08)`. Dark preview rim 0.95 dp white .45. Keep scrolling cards opaque. For rows bring in 15 sp/20 labels, 16–18 dp icons, 14 dp horizontal inset, 10 dp gap and ink .10 pressed fill where appropriate. Reserve radius 16 for menu rows, maintain list separators, money values and existing swipe actions. |
| [`kit.tsx`](../../app/src/ui/kit.tsx), `Segmented` and `SwipeTabs` | Match 4 dp inset/gap, rail black .05 / white .08, neutral resting highlight and 13–14 sp semibold. Set options to 40/48 dp hit rows for phone use. Reuse the TabBar tracking and release configs on segmented drag. `SwipeTabs` continues to own content paging. |
| [`app/src/app/settings.tsx`](../../app/src/app/settings.tsx), native `Switch` consumers | There is no kit Toggle. First style existing RN switches with track `#c6c5c9` / `#34353b`, gold on and white thumb. For the next pass add a shared controlled Toggle with a 64×28 dp track, radius 14, and 37.8×23.8 dp thumb with 2.1 dp inset, 44 dp hit height, switch role and checked state. Use white → `#e9ebef` gradient at rest and clear-looking gradient on 1.55 growth with overflow allowed. Use 40/1 drag, 15/.70 settle, 16/.60 swell and source flick threshold .11 dp/ms. Preserve async callbacks, test IDs and permission/biometric paths. Other native consumers are `app/src/app/{card-edit,page-edit}.tsx`, `app/src/features/{CategoriesSettings,RulesSettings}.tsx` and `features/tabs/khata.tsx` under `app/src`. |
| [`app/src/ui/menu.tsx`](../../app/src/ui/menu.tsx), `MenuHost` | Replace 0.9-scale ZoomIn with a rounded-rect morph from measured anchor bounds or the existing last-touch point. Measure/clamp final width and height before animating, then apply the Grow springs, lead/follow progress exponents and content fade. Use radius 24, 6 dp padding, radius 16 rows with 48 dp targets, px 14, 15 sp text and current ink .10 pressed fill. Use Popup double shadow in light and single in dark. Start with the static panel from Glass (or fallback 86% fill on uncomplicated backgrounds) and nearest visible hairline to the 0.3 px reference. Keep the 12 dp safe edges, scrolling and dismiss/Back behavior. Tie callbacks to one choice and preserve dismissal cleanup for navigation. |
| [`app/src/app/_layout.tsx`](../../app/src/app/_layout.tsx) and [`app/src/ui/SheetScroll.tsx`](../../app/src/ui/SheetScroll.tsx) | Apply Dialog’s radius 38 to the sheet top corners, horizontal 22 dp, with 16 dp content gaps and 48 dp pill actions. Use a mostly opaque body for forms and the frosted treatment on a floating footer if needed. Keep `capture` fit-to-content and review/entry/count/page-edit/card-new/holding at .95. Use existing OS drag, grabber, Back and focus. `SheetScroll`’s 420 ms deferred focus and nested keyboard scroll remain tied to native presentation. For a Kozu-owned centered alert only, use the dialog .92→1 sampled 600 ms scale, 200 ms opacity, 150 ms out to .97 and 30% black dim. |
| [`app/src/ui/toast.tsx`](../../app/src/ui/toast.tsx), `ToastHost` | Replace solid dark pill with static Glass radius 22, minHeight 48, px 16/12 and gap 12, shadow `0 10px 30px rgba(0,0,0,.10)`, theme ink and semantic icon. Undo can use a 32 dp face with 44 dp hit target, px 14 and 13 sp semibold. Enter with .8→1 on 16/.60 and 200 ms alpha, skip the upstream gather delay for immediate feedback. Leave in 150 ms to 1.03 and alpha zero, applying the existing swipe direction to translate. On failed swipe, spring from release position and clear offsets after completion. Current unconditional finalization clears them immediately. Keep single visible toast, Undo priority, live region, existing timeout rules and bottom/safe-area placement. |

### Other component placements

These are **inferred** placements using current entry points. Components without a direct use can remain in the shared catalog until Kozu adds the corresponding interaction.

- Reuse the Input/Search skin on [`app/src/app/search.tsx`](../../app/src/app/search.tsx), Notes and Diary search. On web, `web/src/ui/Notes.tsx` already has a native search field. Apply the 48 px field style there and use visible filters for current categories. A later layered search can drive scope from existing result groups and use Search’s quick open/close configs.
- Use Select presentation for `app/src/features/AccountPicker.tsx` and web Shell’s lock-time selector. Keep lengthy account lists scrollable and native select semantics until a keyboard-complete web popover exists. Use Menu / Dropdown / Popover for existing overflow actions or anchored options. Use Accordion for an existing disclosure such as expandable report/filter content, with opacity and measured height in place of per-row live blur.
- Use Checkbox on LinkScreen’s remember-browser option before considering editor checklists. Keep native checked/form behavior. Canvas sliders and Slide to Confirm have no required shared-kit replacement. For a future continuous slider, port the value spring and press lens first. For an explicitly deliberate confirmation, use the threshold and return spring with a labeled accessibility activation alternative.
- Use the existing [`app/src/ui/DatePicker.tsx`](../../app/src/ui/DatePicker.tsx) calendar for marked diary dates; reserve DateReel for a compact time/date-only selector where wheel access fits. Use Counter timing only on deliberate numeric updates via `kit.tsx`’s existing optional `Amount` roll, with privacy masking honored. Apply Badge material to short decorative status labels while leaving full sync-status text readable. Keep `app/src/ui/Icon.tsx` as the icon source and size glyphs to each new face.
- Use Action Button state styling where a single operation already has a pending state, such as LinkScreen’s Unlock/Open Kozu. Preserve progress and error announcements. Use a small cross-fade for Sweep/Gather where an existing transition has a clear start and finish. Whole-page distortion has little benefit during routine navigation.


### Web files and pasteable CSS

- [`web/src/ui/Shell.tsx`](../../web/src/ui/Shell.tsx) renders `.top`, `.top-inner`, `.tabs`, the sync-status button, lock-time select, Lock and Sign out. Add `glass-toolbar` to `.top`, `glass-tabs` to the tab list, and `glass-button` to selected quiet actions. Keep the mobile wrapping and horizontally scrollable tab rail. For the moving highlight, measure the old/new button boxes relative to an inner rail, including scroll offset. Place one inert highlight below labels, move it on selection, then return to the selected button’s static fill. Arrow keys should move among the existing role=tab controls, with one tab stop. Lock-time select can use a 40 px glass trigger with native menu.
- [`web/src/ui/LinkScreen.tsx`](../../web/src/ui/LinkScreen.tsx) already has `.gate-card`, `.tabs`, QR and code `.card` states, `.field` inputs and a native checkbox. Add `glass-tabs` to the mode switch, `glass-card` to the state cards inside the gate and `glass-field` to the input elements. Keep the QR’s opaque white background and 10 px pad as in source. Style the checkbox with the `glass-check` class. Apply the quiet button CSS to retry/secondary actions and preserve gold and progress states for the main actions. When implementing animated label changes, keep native submit, password-manager/autocomplete, OTP, keyboard and existing live error semantics.
- [`web/src/styles.css`](../../web/src/styles.css) already handles the manual/system theme and reduced-motion override. Append the rules below after existing component rules. The classes are opt-in. `light-dark()` follows the existing root `color-scheme`. The base backgrounds keep cards and fields readable without compositor blur. `glass-panel`, `glass-dialog`, `glass-toast` and `glass-row` are for matching floating surfaces as they are added. Use `transform-origin` from the real anchor for a popup. Add/remove `data-open`, keep the outgoing surface mounted through its exit, then unmount it. Make closed content inert during exit and restore focus to the trigger.

**Inferred port CSS.** Dimensions, frost and shadows are derived from the recipes above. The static gradients and CSS easing approximate dynamic lighting and spring motion.

```css
:root {
  --lg-frost: light-dark(rgb(255 255 255 / .60), rgb(0 0 0 / .60));
  --lg-safe: light-dark(#f8f8fa, #232327);
  --lg-menu-fallback: light-dark(rgb(255 255 255 / .86), rgb(23 23 23 / .86));
  --lg-menu-line: light-dark(rgb(0 0 0 / .10), rgb(255 255 255 / .14));
  --lg-rim: light-dark(rgb(0 0 0 / .08), rgb(255 255 255 / .79));
  --lg-rail: light-dark(rgb(0 0 0 / .05), rgb(255 255 255 / .08));
  --lg-selected: light-dark(#fff, #404040);
  --lg-hilite: light-dark(rgb(255 255 255 / .48), rgb(255 255 255 / .14));
  --lg-hilite-low: light-dark(rgb(255 255 255 / .08), rgb(255 255 255 / .035));
  --lg-menu-shadow: light-dark(
    rgb(0 0 0 / .105), rgb(0 0 0 / .34)
  );
  --lg-menu-tight: light-dark(rgb(0 0 0 / .045), transparent);
  --lg-ease: cubic-bezier(.23, 1, .32, 1);
}

.top.glass-toolbar {
  background: linear-gradient(140deg, var(--lg-hilite) 0%, transparent 48%), var(--lg-safe);
  border-bottom: 1px solid var(--sep);
  box-shadow: 0 3px 10px var(--lg-menu-tight), 0 20px 48px var(--lg-menu-shadow);
}
.tabs.glass-tabs { padding: 4px; gap: 4px; background: var(--lg-rail); }
.tabs.glass-tabs button {
  min-height: 40px;
  border-radius: 999px;
  padding: 0 16px;
  font-size: 14px;
  transition: color 200ms ease;
}
.tabs.glass-tabs button[aria-selected="true"] {
  background: var(--lg-selected);
  box-shadow: none;
}
/* Put the optional traveling pill inside a positioned inner rail.
   Set its x/width from measured tabs and use the flag only while it is visible. */
.glass-tabs .glass-tab-lens {
  position: absolute;
  inset: 4px auto 4px 0;
  width: var(--lg-lens-width);
  border-radius: 999px;
  pointer-events: none;
  transform: translateX(var(--lg-lens-x)) scale(var(--lg-lens-sx, 1), var(--lg-lens-sy, 1));
  background: linear-gradient(140deg, var(--lg-hilite), transparent 55%), var(--lg-selected);
  box-shadow: 0 3px 10px rgb(0 0 0 / .12);
  transition: transform 250ms var(--lg-ease), width 250ms var(--lg-ease);
}
.tabs.glass-tabs[data-lens] button[aria-selected="true"] { background: transparent; }
.glass-tabs[data-dragging] .glass-tab-lens { transition: none; }

.btn.glass-button {
  min-height: 40px;
  border-radius: 999px;
  padding-inline: 20px;
  border: 1px solid var(--lg-menu-line);
  background: linear-gradient(145deg, var(--lg-hilite) 0%, var(--lg-hilite-low) 40%, transparent 63%), var(--lg-safe);
  box-shadow: 0 1px 2px rgb(0 0 0 / .09);
  transition: transform 180ms var(--lg-ease), filter 150ms ease;
}
.btn.icon.glass-button { width: 44px; min-height: 44px; padding: 0; }
@media (hover: hover) {
  .btn.glass-button:enabled:hover { transform: scale(1.04); }
}
.btn.glass-button:enabled:active { transform: scale(1.08); }

.gate-card .card.glass-card {
  padding: 16px;
  border-radius: 28px;
  background: var(--lg-safe);
  border: 1px solid light-dark(transparent, rgb(255 255 255 / .45));
  box-shadow: 0 16.5px 36px rgb(0 0 0 / .08), 0 26.4px 55.9px rgb(0 0 0 / .08);
}
.field.glass-field {
  min-height: 48px;
  border-radius: 24px;
  padding: 10px 18px;
  font-size: 16px;
  background: var(--lg-safe);
  border: 1px solid var(--lg-menu-line);
}
.field.glass-field:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.glass-check {
  width: 22px;
  height: 22px;
  accent-color: var(--accent);
}

.glass-panel, .glass-dialog, .glass-toast {
  background: var(--lg-safe);
  border: 1px solid var(--lg-menu-line);
}
.glass-panel {
  border-radius: 24px;
  min-width: 176px;
  padding: 6px;
  box-shadow: 0 20px 48px var(--lg-menu-shadow), 0 3px 10px var(--lg-menu-tight);
  opacity: 0;
  pointer-events: none;
  transform-origin: var(--lg-anchor, top center);
  transform: scale(.90);
  transition: opacity 120ms ease-out, transform 200ms var(--lg-ease);
}
.glass-panel[data-open] {
  opacity: 1;
  pointer-events: auto;
  transform: scale(1);
  transition-duration: 160ms, 250ms;
}
.glass-row {
  min-height: 40px;
  border-radius: 16px;
  padding-inline: 14px;
  gap: 10px;
  font-size: 15px;
  font-weight: 500;
}
.glass-row:is(:hover, :focus-visible, [data-highlighted]) { background: var(--lg-rail); }
.glass-dialog {
  border-radius: 38px;
  max-width: min(448px, calc(100vw - 32px));
  padding: 23px 22px 14px;
  box-shadow: 0 28px 70px rgb(0 0 0 / .16);
  opacity: 0;
  transform: scale(.97);
  transition: opacity 150ms var(--lg-ease), transform 150ms var(--lg-ease);
}
.glass-dialog[data-open] {
  opacity: 1;
  transform: scale(1);
  transition: opacity 200ms ease-out, transform 600ms var(--lg-ease);
  transition-timing-function: ease-out, linear(0,.094,.303,.54,.752,.914,1.02,1.076,1.094,1.089,1.07,1.048,1.027,1.011,1,.993,.991,.991,.993,.995,1);
}
@starting-style {
  .glass-dialog[data-open] { opacity: 0; transform: scale(.92); }
}
.glass-toast {
  border-radius: 22px;
  padding: 12px 12px 12px 16px;
  box-shadow: 0 10px 30px rgb(0 0 0 / .10);
  transition: opacity 150ms ease-out, transform 300ms cubic-bezier(.32,.72,0,1);
}

@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .top.glass-toolbar {
    background: linear-gradient(140deg, var(--lg-hilite) 0%, transparent 48%), var(--lg-frost);
    -webkit-backdrop-filter: blur(10.25px) saturate(1.5);
    backdrop-filter: blur(10.25px) saturate(1.5);
  }
  .gate-card .card.glass-card {
    background: light-dark(rgb(255 255 255 / .85), rgb(40 40 40 / .62));
    -webkit-backdrop-filter: blur(3px) saturate(1.5);
    backdrop-filter: blur(3px) saturate(1.5);
  }
  .field.glass-field {
    background: light-dark(rgb(255 255 255 / .74), rgb(20 20 20 / .74));
    -webkit-backdrop-filter: blur(3.5px) saturate(2);
    backdrop-filter: blur(3.5px) saturate(2);
  }
  .glass-panel {
    background: var(--lg-menu-fallback);
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
  }
  .glass-dialog, .glass-toast {
    background: var(--lg-frost);
    box-shadow: inset 0 0 0 .3px var(--lg-rim), 0 10px 30px rgb(0 0 0 / .10);
    -webkit-backdrop-filter: blur(10.25px) saturate(1.5);
    backdrop-filter: blur(10.25px) saturate(1.5);
  }
  .glass-dialog { box-shadow: inset 0 0 0 .3px var(--lg-rim), 0 28px 70px rgb(0 0 0 / .16); }
}
@media (prefers-reduced-motion: reduce) {
  .btn.glass-button:enabled:is(:hover, :active) { transform: none; }
  .glass-panel:not([data-open]), .glass-dialog:not([data-open]) { visibility: hidden; }
  .glass-dialog, .glass-dialog[data-open] { transform: none; }
  .glass-tabs .glass-tab-lens { display: none; }
  .tabs.glass-tabs[data-lens] button[aria-selected="true"] { background: var(--lg-selected); }
}
```

**Web behavior follow-through.** CSS sets appearance. The traveling pill and popup anchor variables need measurements from React. For a drag, update `--lg-lens-x` continuously without transitions and enable settling on release. Preserve native select and checkbox keyboard behavior with real controls. For a range control use a native range input and apply the track/thumb dimensions from the slider table to browser-specific pseudo-elements. For Modal/Accordion/Toast, apply the recipes to state transitions driven by the corresponding DOM controls. No new web toast is needed to restyle the existing sync status or inline error.

### What the rendering can reproduce

- Android Expo blur samples a registered target. The Android target and SDK 31+ path already used by Kozu can frost live content. The filter intensity has no direct sigma conversion or saturation setting. A Reanimated scale stretches rendered content and can move or grow the highlight. Browser DOM capture and WebGL2 refractive sampling require a separate captured texture and GPU renderer. Expo BlurView has no exposed texture sampler for these controls. Use clipped native blur or a readable tint, a rim gradient and a traveling capsule as the low-cost implementation. A small Skia shader could approximate signed-distance displacement, channel split and magnification if a suitable non-sensitive texture is available. [Expo BlurView API](https://docs.expo.dev/versions/latest/sdk/blur-view/) · [React Native Skia](https://shopify.github.io/react-native-skia/)
- On web, the MIT renderer can run with DOM capture and WebGL2, in an isolated prototype first. `site/src/playground.tsx` already demonstrates the kit using fictional data. Kozu’s vault web app has its own styling and would need to supply the upstream utility CSS, UI SDK primitives and canvas runtime for a direct integration. Static `backdrop-filter` can frost and saturate existing composition. A gradient and inset stroke can suggest rim light. Edge-dependent RGB displacement, environment mirroring, magnification, gooey joins and page ripples require the corresponding engine. A single animated rounded rectangle or a coordinated pair of tints approximates a joining popup. Keep rendering on the existing view layer and use synthetic public fixtures when evaluating capture paths. [Upstream installation](https://liquidglass.onemorethink.dev/docs/installation/)

## Order by visible impact per effort

| Rank | Change | Why this order |
| --- | --- | --- |
| 1 | Tune native Glass presets, resting tab capsule, web shell/login CSS and floating control sizes | High visibility on every open and tab switch. Mostly tokens and styles in existing shared entry points. |
| 2 | Port continuous tab drag and spring landing, including `Segmented` and the web highlight | Most recognizable interaction. Builds on existing gestures and current selection state. |
| 3 | Match `MenuHost`, QuickHold, popovers and sheet styling | Large visible surface on explicit actions. Static frost works immediately, with anchor geometry as a second pass. |
| 4 | Apply pill Fields, targeted button press, settings switches and toast treatment | Broad consistency. Preserve text-entry and accessibility behavior, then add thumb and toast motion from shared configs. |
| 5 | Choose targeted components where the interaction already exists | Async action states, checkbox, layered search, accordion, date reel, numeric counter and deliberate sliders each need more integration and have fewer entry points. |
| 6 | Evaluate real refraction, droplet joins and page waves | Highest renderer and device-testing cost. Compare one floating surface against the CSS/native fallback before enabling more live effects. |

Verification for implementation should compare a bright and busy synthetic background in both themes, Android API 30 and 31+, large text, TalkBack, keyboard and reduced motion, then verify swipe cancel, tab/keyboard selection, Undo, focus after sheet open and browser form autofill. The catalog is a source audit. Visual parity and frame-time measurements require a later implementation.
