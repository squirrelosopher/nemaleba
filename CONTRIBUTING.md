# Contributing

The useful contributions here are rarely about the website. They are about reading what a
utility publishes, and there are around a hundred and fifty utilities in Serbia that this
site does not read yet.

```
git clone git@github.com:squirrelosopher/nemaleba.git
cd nemaleba
npm install
npm run dev
```

Copy `.env.example` to `.env` before running `npm run check`: the public variables have to
exist for `$env/static/public` to declare them, though they can be left empty. Nothing
else needs them — the push keys only matter if you are working on notifications.

The dataset is committed, so the site has real data without touching any source. Use Node 24
(`nvm use` reads `.nvmrc`).

## Browser tests

Run the Playwright tests against a fresh production build. They use Chromium with the
Pixel 9 profile for Android, and WebKit with the iPhone 15 and iPad Mini profiles for iOS.
WebKit is not optional: Safari handles focus differently, and a search that worked on
Android once did nothing on an iPhone.

```sh
npx playwright install --only-shell chromium webkit
npm run build
npm run test:e2e
```

`npm run test:android` runs the Android profile alone.

## Adding a water utility

Nearly all of it is one file. `OutageSource` is the whole contract — an id, a utility, a
label, a `Provider` carrying the phone number and coverage, and a `collect()` that returns
rows. Nothing else changes.

1. Find the source. Candidates come from the industry body's member directory at
   [udruzenjevodovoda.org/clanovi](https://udruzenjevodovoda.org/clanovi), which is the
   only reliable list; the domains follow no pattern. Eleven of the members answer on
   `/wp-json/wp/v2/posts`, which is the easiest shape to read.
2. Write `scripts/sources/<name>.ts` implementing `OutageSource`, and a parser under
   `scripts/parsing/` if the announcements need one. Several existing parsers
   (`waterProse.ts`, `vikAnnouncement.ts`) already handle common shapes.
   Pass WordPress posts through `readAnnouncements`, which shows an announcement in its own
   words when your parser finds nothing in it. List every city it writes rows for in
   `coverage`, and set `newestWithinDays` if the utility is busy enough to have one.
3. Add it to `SOURCES` in `scripts/sources/outageSources.ts`.
4. Capture a fixture: add the URL to `scripts/dev/sourceFixtures.ts` and run
   `npm run fixtures`.
5. Add a case to `scripts/parsing/parsers.test.ts` and run `npm test`.
6. Lay the parsed rows beside the page. Seven sources here once parsed without an error,
   gave a healthy number of rows, and left out the outage of the day.

A source without a fixture is a source nobody can change safely. The parser tests are the
only check that catches a parser quietly changing its mind, because the source-health
check counts rows rather than reading them — and a wrong row counts the same as a right
one.

## What makes a change hard to accept

**Saying more than the data supports.** The site's failure mode is not showing a wrong
row, it is showing silence that a reader takes for "nothing is wrong". A parser that
guesses, a match that is probably right, a subscription that fires most of the time —
each of those tells somebody their water is on when it is off. Where precision cannot be
had, the page says so in words.

**Claims that were not measured.** Most of the numbers in the README came from measuring
the committed dataset, and several of them overturned what seemed obvious: settlement
matching looked like 56% and was 26% once matches against the town's own name were
refused. If you are asserting a rate, measure it.

**Parsing without a fixture**, for the reason above.

## Reporting a wrong phone number

`src/lib/domain/waterUtilities.ts` was assembled by hand from utilities' own pages.
Numbers change and some were never published as a fault line at all. An issue naming the
municipality and where you found the correct number is enough.

## Style

`.claude/CLAUDE.md` is not here, but the code follows a few rules worth knowing: no magic
values, early returns over nesting, `{}` on every `if`, comments that say what a block does
and why rather than how, and no documentation comments on methods — the signature carries
the contract.

Commit subjects are imperative and under fifty characters; the body explains what and why,
never how.
