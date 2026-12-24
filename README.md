# nemaleba.rs (WIP)

Искључења струје и воде у Србији. Static site on GitHub Pages, refreshed hourly by GitHub Actions.

## Data sources

| Utility | Source | Shape |
| --- | --- | --- |
| Electricity | ЕПС Дистрибуција | 5 regional HTML feeds × 4 days, all of Serbia |
| Water | ЈКП Водовод Крагујевац | WordPress REST API (`/wp-json/wp/v2/posts`) |
| Water | Београдски водовод (БВК) | HTML scrape of `/kvarovi-na-mrezi/` + `/planirani-radovi/` |
| Water | ЈКП ВиК Нови Сад | WordPress REST API, category `najava-radova-sr` |
| Water | ЈКП Наиссус Ниш | WordPress REST API, category `servisne-informacije` |
| Water | ЈКП ВиК Панчево | WordPress REST API, category `кварови-искључења` |
| Water | ЈКП Водовод Сремска Митровица | WordPress REST API, category `iskljucenja` |
| Water | ЈКП Водовод Рума | WordPress REST API, category `obavestenja` |
| Water | ЈКП Водовод Инђија | WordPress REST API, categories `хаварије` and `радови` |
| Water | ЈКП Водовод Бор | WordPress REST API, category `radovi-dnevni` |
| Water | ЈКП Горњи Милановац | WordPress REST API, category `сервисне-информације` |
| Water | ЈКП ВиК Зрењанин | WordPress REST API, category `vesti`: a daily list, and prose for the large ones |
| Water | ЈКП Водовод Ваљево | WordPress REST API, in Latin script |
| Water | ЈП Водовод Врање | WordPress REST API |
| Water | ЈП Јединство Кладово | WordPress REST API, service information |
| Water | ЈКП Водовод Чачак | WordPress REST API: planned works in the title, faults in one post rewritten daily |
| Water | ЈКП Водовод Лесковац | HTML scrape of `servisne-informacije.php` |
| Water | ЈКП Водовод Пожаревац | HTML scrape of `/vesti` |
| Water | ЈКП Водовод Крушевац | the site's own JSON, `/api/info-servis`: settlement by settlement, nearly every day |
| Water | ЈКП Водовод Ужице | HTML scrape of `/vesti/aktuelnosti_1` and its five newest articles, in Latin script |

Candidate utilities come from the industry body's own member directory at
udruzenjevodovoda.org/clanovi, which is the only reliable list; the domains follow no
naming pattern. Of the 36 members listed, eleven answer on `/wp-json/wp/v2/posts`, and of
those only some publish outages in a category worth reading: Loznica's `Kvarovi` stopped in
2019 and Zaječar's in 2023.

Two were looked at on 24 December 2026 and left out. Šabac publishes its interruptions, but
its site answered one visit with a redirect to a page that is not its own, and every row here
links the reader to where it came from. Subotica's site did not answer at all.

Every source is asked with a browser's user agent, because a third of these hosts refuse
one that says it is a collector (`scripts/sources/httpClient.ts`).

Ruma's waterworks supplies two municipalities and Novi Sad's announces for Sremski
Karlovci as well, so one source answers for several pages. A settlement in a title is looked
up in the address register to find whose it is: Врдник is Irig's.
Kruševac's list gives the settlement before the dash and its streets after it; an entry with no
dash is a village, a quarter or a street, and the notice does not say which, so it stands under
the city by the name it was given. Užice's articles carry a day and a month and no year, which
is taken from the order they stand in.
Inđija splits faults and planned works into two categories, the same shape as BVK,
which is where its `OutageKind` comes from. Gornji Milanovac files the water report in the
same category as funeral notices, so the title has to be matched before the body is read,
and only the `ВОДОСНАБДЕВАЊЕ` section of it.

The homepage table rolls municipalities up to their parent city — Belgrade's 17 gradske
opštine become one `Београд` row — via `scripts/registry/cityRollup.ts`. That module also
qualifies `Палилула`, which names a city municipality of both Belgrade and Niš and would
otherwise collide on one slug.

Contacts and source links are driven by a `Provider` per source, carrying a phone number,
a `url` and a `coverage` of either `national` or a list of city ids. The footer reads
`coversCity` against the city in the URL, so both of its lines follow the page: the Niš
page cites ЕПС Дистрибуција and Наиссус, the Belgrade municipalities cite Београдски
водовод, and a page that names no city -- the homepage, the notification list -- falls
back to `beograd`, which is what every page showed before.

The two lines answer different questions, so they draw on different lists. *Sourced from*
names only what the page's rows were read from, which is a scraped source or nothing:
Aleksinac cites electricity alone. *To report a fault* also answers for the municipalities
no water source covers, out of `src/lib/domain/waterUtilities.ts` -- a contacts-only
directory of name and number per city, kept out of `registry.json` because it is static
and would otherwise be inlined into all 885 prerendered pages. A city whose own utility is
scraped is deliberately absent from it: that number already travels with the provider, and
recording it twice is how the two drift apart. Irig is in both, being announced for by Ruma
and having a utility of its own, and there the local number is the one shown. A municipality
in neither list shows electricity alone rather than a number nobody answers.

BVK publishes two pages: `/kvarovi-na-mrezi/` (current faults, mapped to
`OutageKind.Emergency`) and `/planirani-radovi/` (announced works, mapped to
`OutageKind.Planned`). Entries whose title contains "Одложени" are postponed and skipped.

EPS returns `403` without a `User-Agent`. Its feeds only list branches that have outages
that day, so `static/data/registry.json` accumulates municipalities across runs and never
shrinks.

## Where the data comes from

None of this data is ours. The site reads what public utilities publish and shows it back,
and the places it names come from the state's own register.

**The Address Register (Адресни регистар)** is published as open data by the Republic
Geodetic Authority (Републички геодетски завод) at [data.gov.rs](https://data.gov.rs/sr/datasets/adresni-registar-shifarnik/)
and [opendata.geosrbija.rs](https://opendata.geosrbija.rs), under the Serbian Open Data
Licence. That licence permits reuse and redistribution, commercial or not, free of charge,
and asks that the source be named — which is what this section is for. What is committed
under `data/rgz/` is derived from it: names and identifiers, with the geometry removed.
The register is refreshed manually each month while GitHub-hosted runners time out
connecting to GeoSrbija. The next site refresh publishes the updated street search
on GitHub Pages. See the [manual RGZ refresh guide](docs/rgz-manual-refresh.md).

**The utilities themselves**, each named on every row that comes from it, and linked in
the footer of the page it appears on:

- ЕПС Дистрибуција, for planned electricity outages across the country
- the thirty-odd water utilities listed at the top of this file, each for its own town

Announcements are facts about public services. They are read from pages the utilities
publish openly, reshaped, and always attributed and linked back. Nothing is scraped behind
a login, nothing is republished as though it were ours, and `README` is not the only place
that says so: every outage row on the site carries its own source link.

**The contact directory** in `src/lib/domain/waterUtilities.ts` — phone numbers for the
water utility of each municipality — was assembled by hand from those utilities' own
public pages. Numbers change; corrections are welcome.

## Licence

[GNU AGPL-3.0-or-later](LICENSE). Use it, change it, run it. If you run a modified version
as a public service, the modified source has to be available to the people using it.

That is a deliberate choice and it has a limit worth stating plainly: the AGPL does not
forbid anyone from charging money. What it forbids is taking this work private. If you
want to use it commercially in a way the AGPL does not allow, ask.

## Layout

```
scripts/          data pipeline (Actions)
  sources/        HTTP fetch, one adapter per utility
  parsing/        HTML and announcement parsers
  registry/       accumulating city registry
  emit/           normalised JSON output
  notify/         subscriber directory, delivery log
src/lib/
  domain/         types, no I/O
  address/        folding an announcement's text and the register's onto each other
  text/           Cyrillic ↔ Latin, plurals
  time/           Serbian calendar, day grouping
  search/         city and street lookup
  components/     UI
src/routes/       home, /[city], /[city]/ulica/[street], error
data/rgz/         the Address Register, committed
data/fixtures/    one captured response per source, for the parser tests
worker/           Cloudflare Worker holding push subscriptions
static/data/      generated, committed
```

Adding a utility means adding one `OutageSource` implementation. Nothing else changes.

## Deployment

GitHub Pages, driven by `.github/workflows/refresh.yml`. Four jobs:

| job | runs on | does |
| --- | --- | --- |
| `build` | the Worker's dispatch, `clock.yml` and pushes to `main` | tests the parsers, collects outages, builds the site |
| `deploy` | after `build` | publishes it to Pages |
| `notify` | every run, after `deploy` | waits for the deployment to serve this build, sends pending notifications (never on a push), commits the refreshed dataset back |
| `health` | every run, last | keeps one issue up to date with whatever needs a look |

### What starts a run

The Cloudflare Worker's cron does, on the hours in `scripts/ci/schedule.ts`: hourly from 03
to 09 UTC, every second hour to 20, nothing overnight. GitHub's own `schedule` drops most of
the runs it is given, so it is only the cover: `clock.yml` asks three times an hour whether
a slot has passed that nobody collected for, and starts the refresh if so.

**The Worker's GitHub token** is what lets it start a workflow, and when it stops working the
collections fall back to the few GitHub gets round to. It expired on 16 December 2026, ninety
days after it was made, and the site went from thirteen collections a day to three. Make the
next one a *fine-grained* token for this repository alone, with **Actions: read and write**
and **no expiration**, and give it to the Worker:

```
cd worker
npx wrangler secret put GITHUB_TOKEN
```

Wrangler asks for the value after the command. Typed as part of the command it becomes the
secret's *name*, which Cloudflare shows to anybody who can open the dashboard.

### Being told when something is wrong

The `health` job keeps a single issue labelled `data-health`. It opens when there is
something to look at, gets a comment only when something *new* goes wrong, and closes itself
a day after the last problem was seen. GitHub mails for each of those and for nothing else.
Reported are a source that has not answered for a day, and at once: a parser that failed, a
source that went silent, a page that stopped being updated, slots that nobody collected for,
a place name no register knows, and notifications that could not be sent.

A red run now means the run itself did not work, and the mail GitHub sends about it is the only
one: it is not repeated in the issue. It used to mean any of the above, on every run for as long
as it lasted, and twenty-two mails in ten days about one expired token is how the one that
mattered goes unread.

### Sending exactly once

Whether a reader has already been told about an outage is answered by
`static/data/notified.json`, a ledger that lives in the repository. For each outage it
holds the date and the readers whose push service accepted a card carrying it; a reader
is named by the first 16 hex characters of the SHA-256 of their push endpoint, since the
file is published with the site and an endpoint is all anyone needs to push to it. Four
things stand between that ledger and a reader hearing the same thing twice, and each of
them earned its place by failing.

**A push never sends.** A code push has nothing to announce, and a push-triggered run
would send alongside the scheduled one — both reading the ledger before either wrote to
it. Scheduled runs and the Worker's `workflow_dispatch` both send; on a push, `build`
and `deploy` still run so the site stays current, and only the sending step is skipped.

**One run at a time.** `concurrency: refresh` with `cancel-in-progress: false` keeps two
runs from overlapping however they were started.

**Never send what cannot be remembered.** Whatever was sent has to be written back, or
the next run sends it again. `persist-dataset.sh` retries a moved branch five times and
fails the job rather than passing quietly, so a run that announced something it could
not record is a red run rather than a silent repeat.

**The ledger is merged, not overwritten.** A run reads its ledger from the artifact its
own workflow built, which can be older than what is on the branch by the time it
finishes. `adopt-ledger.sh` unions it with the committed one before sending, and
`persist-dataset.sh` does the same again before committing — and, if the branch moved
under it, re-points at the new tip and retries. The freshly collected dataset wins; the
ledger is the union of both, outage by outage and reader by reader.

Delivery itself is recorded from the outcome, per reader, not from the intention. Each
run sends a reader the outages of today and tomorrow they follow and have not been
recorded against them, and records each card as its push service answers:

| answer | meaning | ledger |
| --- | --- | --- |
| 2xx | sent | recorded for that reader |
| 404, 410 | the subscription is gone | dropped from the Worker, nothing recorded |
| 429, 408, 5xx, no answer | worth another go | left out, so the next run sends it again |
| any other 4xx | the card itself is refused | recorded, since it would be refused every run |

So one reader's failed push no longer hides the outage from them because someone else's
went through: a dead or rate-limited push service costs that reader a delay rather than
a silent miss. An outage leaves the ledger a day after its date, by which time no run
announces it again.

A card that groups every city opens the notifications list, and the list holds only what the
card brought. On a heavy day the card first says less about each outage and then leaves some
out; those are not recorded, and go out with the next run.

### A replaced subscription follows the reader

A push service may swap a subscription
for a new endpoint and tell only the service worker. `static/sw.js` handles
`pushsubscriptionchange`: it subscribes again with the same VAPID key and posts the new
subscription with the reader's cities and preferences to the Worker, reading them from
an IndexedDB record the page keeps (`src/lib/notifications/pushRecord.ts`). If that
fails, the page sends them again on its next visit. The new endpoint is a new reader to
the ledger, so it may hear once more about an outage already announced that day.

### Linking into a deployment that exists

A notification links to the row it is about, so it can only be sent once the deployment
carrying that row is serving it. `notify` therefore `needs: deploy`, and `npm run
await:deploy` then polls `data/registry.json` on the live site until its `generatedAt`
matches the build, for up to ten minutes. Sending earlier pointed readers at a page that
told them the outage had been archived.

`notify` also takes the dataset as a workflow artifact from `build` rather than
collecting it again, so what is announced is exactly what was deployed.

Links in a payload are relative to the app's root (`beograd/?outage=…`, `obavestenja/`),
and the service worker resolves them against its own scope. One run reaches readers of
the custom domain and of the github.io project site, which serves the app under
`/nemaleba/`; an absolute link was right for one of them and opened the wrong page on the
other.

### Configuration

One repository **variable** (Settings → Secrets and variables → Actions → Variables):

| variable | purpose |
| --- | --- |
| `SITE_ORIGIN` | where the site is served, e.g. `https://squirrelosopher.github.io/nemaleba` or `https://nemaleba.rs` |
| `API_ENDPOINT` | Worker origin, baked into the build |

`BASE_PATH`, `PUBLIC_BASE_PATH` and `PUBLIC_SITE_ORIGIN` are derived from `SITE_ORIGIN`
inside the job rather than set by hand: a project site is served under `/<repo>` and a
custom domain from the root, and the first two let the pre-paint locale redirect and the
asset paths work either way, while the last puts absolute URLs into `hreflang`, the link
previews and `sitemap.xml`.

The **secrets** are all optional — without them the site still builds, and the
notification button disables itself rather than failing on tap:

| secret | purpose |
| --- | --- |
| `PUBLIC_VAPID_KEY` | public push key, baked into the build |
| `VAPID_PRIVATE_KEY` | signs push payloads |
| `VAPID_SUBJECT` | `mailto:` contact for the push service |
| `PUSH_ADMIN_ORIGIN` / `PUSH_ADMIN_TOKEN` | lets the job read subscribers from the Worker |

The dataset is committed back by the workflow's own `GITHUB_TOKEN`, which needs
`contents: write` — declared on the one job that commits. Every other job reads only.

### Compute budget

Thirteen runs a day, not twenty-four, and the schedule says why: measured over the 225
announcements in `data/fixtures`, 07:00 and 08:00 local carry a third of the day and
nothing has ever been published between 23:00 and 05:00.

Public repositories are not billed for Actions minutes, so the reason to keep runs few is
the twenty sites being read, not the cost. On a private repository it would matter: a run
is four jobs, each rounded up to the minute, against an allowance of 2,000 a month.

## Working on another machine

```
git clone git@github.com:squirrelosopher/nemaleba.git
cd nemaleba
npm install
npm run dev
```

That is enough to run and develop the site. The dataset is committed, so the app has
real data without touching any source.

Node 24, as `.nvmrc` says; `nvm use` picks it up, and so do the workflows. Wrangler runs on
it too.

### What is not in the repository

`.env` is gitignored and holds the push keys. Without it the notify button disables
itself and `npm run notify` skips, so everything else still works — you only need it to
develop notifications.

```
PUBLIC_API_ENDPOINT=/api
PUBLIC_VAPID_KEY=…
VAPID_PRIVATE_KEY=…
VAPID_SUBJECT=mailto:…
```

`PUBLIC_SITE_ORIGIN` and `PUBLIC_BASE_PATH` may be left empty locally. Without the first,
`hreflang`, the canonical link and the link-preview tags are simply omitted rather than
emitted with a wrong origin.

Recover the values from **Settings → Secrets and variables → Actions**. Secrets cannot be
read back once set, so if they are lost they have to be rotated — except the VAPID pair,
which cannot be (see below). Keep `PUBLIC_API_ENDPOINT=/api` locally so the dev server's
own endpoint is used rather than the deployed Worker.

`worker/.admin-token` is also gitignored and is the same value as the
`PUSH_ADMIN_TOKEN` variable, so it can be recovered the same way.

Do not generate fresh VAPID keys to replace lost ones. Every existing subscription is
encrypted against the old public key, so replacing them silently orphans every
subscriber.

### Where the pieces live

| thing | where |
| --- | --- |
| repository and CI | github.com/squirrelosopher/nemaleba |
| site | GitHub Pages, published by the `deploy` job |
| refresh schedule | the Worker's crons in `worker/wrangler.toml`, covered by `.github/workflows/clock.yml` |
| push subscriptions | Cloudflare Worker `nemaleba-push` + D1 `nemaleba-subscriptions` |
| secrets | GitHub Actions secrets; `ADMIN_TOKEN` also a Wrangler secret |

## Commands

```
npm run data        collect and write static/data
npm run notify      push new outages to subscribers
npm run await:deploy  wait until Pages serves the build just made (CI only)
npm run dev         dev server, incl. local /api/push/subscribe
npm run build       static build into build/
npm test            parsers, pipeline, notifications and the Worker
npm run check       types: the site, the scripts and the Worker
npm run test:e2e    Android, iPhone and iPad browsers against the last build
npm run check:sources  read every live source once and say what it gave
npm run push:keys   generate VAPID keys
npm run push:test   send one notification to local subscribers
```

In `npm run dev`, appending `?fail` to any city URL makes its load throw, so the generic
error page can be looked at: `http://localhost:5173/kragujevac/?fail`. A URL for a place
that does not exist gives the 404 page instead.

## Locale and prerendering

The locale lives in the URL, so the markup that arrives is already in the right language
and nothing is corrected after it is on screen.

| URL | locale |
| --- | --- |
| `/aleksinac` | Serbian Latin, canonical, indexed |
| `/sr-cyr/aleksinac` | Serbian Cyrillic, indexed |
| `/en/aleksinac` | English, indexed |

`/sr-lat/aleksinac` was prerendered too, as a byte-identical copy of the bare URL whose
canonical pointed back at it. Nothing in the site linked to it -- `localePath` returns the
bare path for Latin, so both the locale toggle and the `hreflang` tags point there -- and
crawlers were told to ignore it, so it was a quarter of the build serving nobody.
`static/_redirects` sends it to the canonical instead, which is a better answer than a
copy for the only reader it ever had: someone who typed the prefix.

Latin is served bare because it is what most people type into a search box. `src/params/locale.ts`
keeps a city slug from being read as a locale, `src/lib/i18n/routing.ts` builds links that
keep whichever form the reader arrived on, and `src/hooks.server.ts` resolves the `lang`
attribute while the page is generated, since it sits above anything Svelte renders.

A reader who chose a locale earlier and then opens a bare URL is redirected to their
prefix by the inline script in `app.html`, before the first paint. A URL that names a
locale always outranks the stored choice, which also makes a redirect loop impossible.

This replaced an earlier approach that prerendered only Latin and hid the page until
hydration could correct it. That was a race: it cost non-default readers a blank page on a
cold load, and it left the other two languages invisible to crawlers.

Every page exists in all three forms, so `prerender.entries` in `svelte.config.js` is
built from the city list rather than crawled — roughly 790 pages, about half a minute.

## What is prerendered, and what is not

The rule is: prerender what strangers arrive at, serve dynamically what readers navigate
to.

| level | count | prerendered |
| --- | --- | --- |
| city or municipality | 130 × 3 locales | yes |
| `/{city}/komentari` | 130 × 3 | yes |
| street | 58,947 | no |

A shared `/nis/` link previews with an `og:` title and a description carrying live outage
counts, and WhatsApp, Viber and Facebook do not execute JavaScript; those group chats are
how this site travels. Google ranks the same pages for "nema struje &lt;city&gt;". Both
arguments are about *strangers*, and neither applies to a street: a reader reaches
`/{city}/ulica/{street}` by typing in the search box, which is a client-side navigation
with the dataset already in hand, so the page costs nothing to render there and 58,947 ×
3 would be 176,841 files.

`export const prerender = false` on that route puts it behind the SPA fallback:
`adapter-static` writes `404.html`, GitHub Pages serves it for any unknown path, and the
app routes itself from the URL.

The status line is the one thing that does not come out right. GitHub Pages has no
redirects file, so a street page renders correctly but answers `404`. Nothing depends on
it — street pages are absent from the sitemap and are reached from the site's own search
— and `static/_redirects` records the rule that would fix it on a host that reads one.

`static/.nojekyll` is required and easy to lose: without it GitHub Pages runs the output
through Jekyll, which drops directories beginning with an underscore, and `build/_app`
holds every script and stylesheet the site has.

The comments pages are 26 MB of a 59 MB build and their content comes from the Worker at
runtime, so they look like the next thing to drop. They are not, yet: `+layout.ts` awaits
`registry.json` before even the header can paint, so unprerendering them today buys disk
and costs a blank screen on every cold load. The change worth making first is deferring
that load, which would speed up every page.

## Street search

`static/data/streets/` is the register's street list, sharded on the first letter of the
slug — 33 files, 2.5 MB in total, the largest 268 KB. A reader's first keystroke names
the file, so nothing is fetched until they type and nothing is fetched twice. The slug
folds both scripts onto the same letters, so `beogradska` and `Београдска` ask for the
same shard, which is what the city search already relied on.

Written by `scripts/emit/streetIndex.ts` on every run rather than imported once, so a
municipality that gains a page gains its streets with it. A street whose municipality has
no page is left out: 58,947 of the register's 71,221 are offered, and a search result that
leads nowhere is worse than one that is missing.

A street name is rarely unique — Београдска is in dozens of municipalities — so a result
row names the place as well, and the city is the tie-break in the ordering rather than
whatever order the register happened to be walked in.

The street page answers one question, and says so outright when the answer is nothing.
An announcement that describes its area without naming a street cannot be attributed to
one, so "no announcement names this street" is printed with the reason beside it and a
link to everything the city has. A reader who read silence there as "nothing is wrong"
would have been misled by us.

## Source health

No single source can stop the publish, and none is taken at its word when something is off.
`static/data/sources.json` records how each one was read, and these make it *unverified*:

| fault | what happened |
| --- | --- |
| `unreachable` | the host refused, timed out or answered with something else, three times over |
| `frozen` | it answers, but its newest announcement is older than that utility ever goes without one |
| `parser` | the page changed shape: the parser threw, or a part that lists outages gave none |
| `silent` | read without trouble and gave nothing, where the last readable run gave something |

`registry.json` carries the cities behind each in `unavailable`, and the site says there that
the data is not confirmed instead of "no outages". Only when not one source can be reached is
nothing published: that is this end's network and not theirs. Many failing together is not. About
ten of the waterworks sit behind the same firewall, and when it turns a run away the rest of the
country still gets its page.

**A page can be wrong only in its age.** BVK's own cache served its page of 29 September
until 24 December: it answered 200, it parsed, it gave thirteen rows an hour, every check
was green, and Belgrade was told for three months that it had no water outages. BVK is now
asked at an address its cache has not seen, and age is judged page by page, so that a fresh
page does not vouch for a frozen one beside it: BVK's list of faults by its newest fault, each
of EPS's pages by the day printed on it. A busy utility with a single feed states how recent
its newest announcement has to be (`newestWithinDays`).

**An announcement no parser takes apart is still shown**, in the utility's own words
(`scripts/parsing/unparsedAnnouncement.ts`). On 17 December all of Zrenjanin was without
water from nine to noon; the notice was prose where the parser looked for a list, and the
page said nothing.

**What was announced for today and later outlives a bad hour.** When a source cannot be read
the site keeps, for up to a day, the rows it already knew about dated today or later. Past
ones are never carried, so yesterday's outage is not shown as today's.

Set `ALLOW_EMPTY_SOURCES=1` for a run whose silence is known to be genuine; a source that is
silent by nature says so with `silenceIsExpected`.

## Preferences and subscription state

Language (`nemaleba:locale`), theme (`nemaleba:theme`) and the subscribed-city cache
(`nemaleba:cities`) live in `localStorage`. No cookies, nothing sent to a server.

Subscription state is *not* trusted from `localStorage`. On mount the button reads the
cache for an instant render, then reconciles against the server: it takes the browser's
`PushSubscription` endpoint and asks `GET /cities?endpoint=…` which cities that endpoint is
registered for. Clearing site data therefore cannot leave someone subscribed with no way
to opt out.

## Push notifications

Subscriptions live in a Cloudflare Worker backed by D1; the site itself stays static.
Actions reads subscribers over a token-protected endpoint and sends VAPID-signed pushes.

```
cd worker
npx wrangler login
npx wrangler d1 create nemaleba-subscriptions     # put the id in wrangler.toml
npx wrangler d1 migrations apply nemaleba-subscriptions --remote
npx wrangler secret put ADMIN_TOKEN
npx wrangler deploy
```

Schema changes live in `worker/migrations` and are named `vMAJOR.MINOR.PATCH__what.sql`.
Wrangler applies the ones a database has not seen and records them in a `d1_migrations`
table, so `migrations apply` is safe to run repeatedly and says what is outstanding:

```
npx wrangler d1 migrations list nemaleba-subscriptions --remote
```

Nothing applies them for you. No CI job touches the Worker or the database, so a schema
change is a deliberate step taken before the deploy that depends on it.

`v1.0.0__init.sql` describes the whole schema as it was at the move to GitHub. From there on
each change is a new file rather than an edit of an earlier one: the first is all `CREATE
TABLE IF NOT EXISTS`, which is safe to re-run but cannot alter a table that already exists.

Every write goes through a rate limit of twenty a minute from one address (`WRITE_LIMITER`).
The free database takes a hundred thousand writes a day from everybody together, and one
script could have spent them.

`ALLOWED_ORIGIN` is a comma separated list, so the Pages URL and the custom domain can
both call the Worker without a redeploy between them. A newly created workers.dev
subdomain serves TLS handshake failures for a minute or two while its certificate is
issued; that is not a misconfiguration.

Then set `PUBLIC_API_ENDPOINT` and `PUBLIC_VAPID_KEY` at build time, and
`VAPID_PRIVATE_KEY`, `PUSH_ADMIN_ORIGIN`, `PUSH_ADMIN_TOKEN` as Actions secrets.

Locally, `npm run dev` serves the same routes under `/api` and stores state in
`.cache/`, so push and comments work without Cloudflare.

### Where a notification opens

`notify_grouped`, off by default, and shown as *Group notifications* on the notifications
page, decides how many cards a run becomes and therefore where each can land. The control
disables itself while neither utility is being notified about, since nothing then arrives
for grouping to shape.

| card | opens |
| --- | --- |
| grouped | `/obavestenja/` |
| one city, one outage | `/{city}?outage={id}` |
| one city, several outages | `/{city}?utility={electricity\|water}`, bare when it covers both |
| any entry in the list | `/{city}?outage={id}` |

Grouped, the single card opens the list. Always, including the runs that happen to touch
only one city — a reader who asked for one card asked for one place to read them, and
choosing by how many cities the weather produced would make where it lands unpredictable.

Ungrouped, one card per city. A city with one outage opens that outage's row, since there
is no ambiguity about which row is meant. A city with several opens the city, because
none of its rows is the one the card is about: landing on one of five, with the other
four reachable only by scrolling back out of it, is the wrong promise.

Whatever shape the card took, the notifications list receives one entry per outage and
every entry points at its own row. That is the payload's `entries` array, which does not
change with the setting — except for a single-outage card, which carries no `entries` and
is remembered as itself. Its own url is therefore also the list's link to that row, and
pointing it at the city once cost the list its only way back to the row.

A single outage also keeps its detail in the card — the time and the streets — since that
is what can be read without unlocking anything.

`?outage={id}` makes the city page open that outage's utility, expand the history if the
outage has already passed, scroll its row into view and blink it three times in that
utility's accent. An id matching nothing — a stale entry after the source edited its
announcement, since ids are content hashes — makes the page look again at the source
before saying anything, and only then report it archived.

Cards are tagged `nemaleba-{city}-{today}`, or `nemaleba-digest-{today}` when grouped, so
a later hour replaces that card rather than stacking a second one beside it. The service
worker therefore has to `navigate()` a tab it finds already open on the city instead of
only focusing it, or a second notification would land where the first one pointed.

## Comments

Anonymous, one municipality at a time, kept for twenty-four hours. `GET /comments?city=`
filters to that window and sorts newest first, so the list is right whether or not the
hourly prune has run; the Worker's `scheduled` handler only keeps the table small.

The author is a truncated hash of `COMMENT_SALT`, the connecting address and a token the
browser keeps in `localStorage`. Address alone would misfire, since Serbian mobile
carriers put whole neighbourhoods behind one address. The raw address is never stored, and
a missing salt makes the Worker refuse comments rather than hash with nothing.

A second hash covers the address on its own. The author hash carries a token the caller
supplies, so clearing site data mints a new one and the allowance starts over; that is
what makes it usable behind a shared address, and it is also why it cannot be the only
thing counted. The address hash carries nothing the caller chooses.

`COMMENT_SALT` is a Worker **secret**, not a `vars` entry:

```
cd worker
npx wrangler secret put COMMENT_SALT
npx wrangler d1 migrations apply nemaleba-subscriptions --remote
npx wrangler deploy
```

Two comments an hour per author and ten per address, both enforced inside the insert
itself — counting first and inserting after let a burst of concurrent posts all read zero
and all land. The wider figure is what a household or a small office would reach in an
hour rather than what one person would. Comments
containing a URL are refused outright, which is where nearly all spam carries its payload.

Locally the dev server mirrors both endpoints and stores them in `.cache/comments.json`,
so nothing reaches the deployed Worker. There is no administrative delete yet: removing a
comment early means `wrangler d1 execute`.

## Outage history

`registry.json` carries the national daily totals and each city file carries its own. The
hourly run rewrites the entry for today. An earlier day can only be raised, when a utility
still lists more outages for it than were counted while it lasted: a notice published late,
or a utility the site has only just begun to read. It is never lowered, because most of them
take a notice down once the water is back. Thirty days are kept and seven are drawn.

## Sitemap and robots

Both are written by the pipeline, which already knows every city, and both are gitignored
as generated output. The sitemap lists the bare Latin URLs plus `/sr-cyr` and `/en`; the
Latin alias is left out because it points back at the bare URL, and the notification pages
are excluded as private to the reader.

## The Worker's routes

| Route | Purpose |
| --- | --- |
| `POST /push/subscribe` | store, replace or clear what an endpoint follows |
| `GET /push/cities` | cities an endpoint is subscribed to |
| `GET`, `POST /push/preferences` | language, utilities and grouping of an endpoint |
| `GET`, `POST /comments` | a municipality's comments of the last day |
| `GET`, `DELETE /subscribers` | token-protected, used by Actions to fan out and to drop dead endpoints |

iOS delivers web push only to PWAs added to the Home Screen. Desktop needs the browser
process alive; Android does not.
