# Plan: the Diary page

Status: built in 1.23.0 (2026-12-11). Not yet built from this plan: People pages listing the days that mention them,
"Add to today's diary" in Scan anything, PDF export (Markdown share works), Maestro flow run on the emulator.

## What the owner wants

A page of its own for the diary: one page per day where you write what happened, what you did, how the day went.
Anything you add from Home during the day (an entry, a spoken note, a scan) also lands on that day's page by itself,
so each day becomes a full record without writing it twice.

## What exists today

- Home's write/speak box (`features/tabs/today.tsx`) books money through the parser. Words that are not money are
  kept in a `diary` record for that date (`review.tsx`, `{ date, text }`) and shown as one block of text on Today.
- Notes have a full block editor (`lib/notes.ts`: headings, checklists, photos, tables), speech input in
  `capture.tsx` (English, Hindi, Gujarati), global search (`lib/search.ts`), reminders (`lib/notify.ts`).

The Diary page builds on these. It does not add a second store for the day.

## The page

Route `app/diary/[date].tsx`; a month view at `app/diary.tsx`.

1. **Top:** date and weekday. Swipe left or right for the day before or after. A mood row (five icons, optional).
2. **Your words:** the notes block editor for the day. You can type or speak (same three languages). It saves as you
   write and before the app locks (`onBeforeLock`).
3. **Moments:** short timed lines from the day ("4:10 pm · Met Rahul at college"). They come from Home or from a
   quick-add field on this page, and each one can be edited or removed.
4. **The day in Kozu:** built automatically, not typed:
   - money spent, earned and moved, with the entries
   - cash counts
   - notes made or edited that day
   - photos and scans
   - cards or IDs added (name only, never numbers)
   - recurring payments that were due
   Each item opens its own page.
5. **On this day:** the same date last month and last year, if written. Only shown when there is something.

### Month view

A calendar with a dot on every day that has writing or moments. Search across all days, plus a filter by mood or
by person or place.

## Home → today's page

- A Home entry that is money keeps working as now. The words that are not money become a **moment** at the current
  time (today they are appended to one long text). The moment keeps its source: written, voice, scan or SMS.
- Hold the send button and pick "Diary only" to skip money reading completely.
- In "Scan anything", photos of plain pages or places get "Add to today's diary".
- Entries dated another day ("kal petrol 500") put their moment on that day, not today (uses `lib/when.ts`).

## People and places

Names that match a khata page (a person or place) link to it. A person's khata page gains a "Diary" list of the days
that mention them. This uses the offline name matching first, and AI only if the owner turns it on.

## Kozu AI (optional, always reviewed)

- **"Write my day":** drafts a few lines from the day's moments and records. Nothing is saved until you keep it.
- **Tags:** suggests a mood and people/places for the day.
- AI gets the diary only when you tap one of these. Cards, IDs and passwords never go into the prompt (existing rule
  in `lib/context.ts`).

## Reminder

An optional evening reminder ("Write today?") at a chosen time through `lib/notify.ts`. It is off by default,
with no streak pressure on screen.

## Data

- The `diary` record type stays (sync, backup and the recycle bin already know it). New fields:
  - `blocks`: the editor content
  - `moments`: `[{ at: "HH:mm", text, source }]`
  - `mood`: an optional 1–5
  - `tags`: people and places
- `text` is still written as a plain-text copy of the blocks, so an older Kozu on another phone keeps showing the
  day. On read, a record with only `text` opens as one paragraph block.
- "The day in Kozu" is computed from existing records by date, in a pure `lib/diary.ts`. Nothing is copied into
  the diary record.
- Everything is encrypted like every other record; deletes go to the recycle bin for 30 days.

## Export

A day or a month to Markdown (`blocksToMarkdown`) or PDF, through the share sheet wrapped in `away()`.

## Tests

- **Unit (vitest), `lib/diary.ts`:**
  - an old `text` record becomes blocks
  - `text` mirrors the blocks
  - the day timeline from mixed records
  - the leftover words of a Home entry become a moment on the right day
- **Maestro:**
  - write a day
  - add a money entry plus a sentence from Home and see both on today's page
  - swipe between days
  - search finds the day

## Open questions: answered (2026-12-11, simplest choice; the owner can change any)

1. **Tab or icon:** no fifth tab. A book icon in Today's top buttons, "Diary" in the plus button's hold menu, and the
   Diary card on Today all open today's page. A tab can come later if it is used daily.
2. **Mood:** five faces, optional; tapping the chosen one again clears it.
3. **"Write my day":** only when tapped (a chip under your words). It never offers itself.
4. **Reminder:** off by default; when turned on (Settings › Auto-fill & reminders) it comes at 9:30 pm, with
   8:30 or 10:30 pm to pick.
