# Floppies

A reading log for comics that ignores editions. Everything is recorded issue by issue. Omnibuses and trades never show up: you mark the issues, whatever they were bound in.

![The library: what came out this week, then your series on shelves by status](documentation/media/library.png)

## Using it

**Find a series and tick what you read.** Search for it, add it, and tick an issue, or open one and mark everything up to it.

![Searching for a series, adding it to the library and marking issues read](documentation/media/clip-add.webp)

**Follow a reading order.** The timeline shows the next issue of what you are reading, and the logos switch between Marvel, DC and Valiant.

![Marking the next issue read, opening its story, then switching to DC](documentation/media/clip-timeline.webp)

**Find something new.** Recommendations has a row for each publisher: lay one out, fold it again, or look for a title.

![Showing all of a publisher's series, folding the row and searching for one](documentation/media/clip-recommendations.webp)

**On a phone**, once it runs on Cloudflare:

![The library, the timeline and the recommendations on a phone](documentation/media/phone.png)

The captures show a demo library, and their covers are drawn for them. `scripts/showcase/capture.cjs` retakes them; how is written at its top.

## Start

```sh
npm install
npm start
```

Then open http://localhost:4747. It works without an account, but comics are much better with one: see *Where comics come from*. Needs Node 22.18 or later. `npm run dev` reloads as you edit. `npm test` runs against a stand-in service, so it works offline.

## On Cloudflare

The free plan is enough. Nothing has to be created beforehand: the database comes with the first deploy.

```sh
npm install
npx wrangler login
npm run deploy                               # prints the address
npx wrangler secret put LONGBOX_PASSWORD     # 12 characters or more, asked for when you open Floppies
npx wrangler secret put METRON_TOKEN         # see below
```

Until the password is set, Floppies shows nothing but a notice. Changing it signs every device out.

Later versions go out with `npm run deploy`, and your log stays. *Export everything* on the Statistics page downloads it: do that now and then, as a backup. *Restore from a file*, next to it, brings it back. `npm run test:cloudflare` runs the tests in Cloudflare's runtime. To try that runtime on your computer, put `LONGBOX_PASSWORD` in `.env` and run `npm run dev:cloudflare`.

The log on your computer and the one on Cloudflare are separate. An export of one can be restored into the other.

The app was first called Longbox. The class `Longbox`, `LONGBOX_PASSWORD` and `data/longbox.db` keep that name on purpose. The `name` in `wrangler.jsonc` has to be that of the worker that holds your log: with another one, Cloudflare would start a second app with an empty log.

Cloudflare's free plan allows 5 million rows read a day. So the app reads what its pages need once, keeps it in memory, and follows each write from there (`server/state.ts`). Every write to those tables goes through it.

## Your data

Floppies keeps no catalogue of its own to look after. The database (`data/longbox.db` on a computer) holds your reading log, and a copy of the series and covers you opened. The copy can be fetched again, your log can't, so back it up.

An export holds your library, what you read and skipped, also in series you have removed since, what you changed in the timeline, and what you removed from the recommendations. Restoring only adds: nothing you have is removed or overwritten, so it undoes a loss, not a mistake.

## New issues

Floppies fetches the series in your library again by itself, one at a time: once a day while a series runs, once a month when it ended. One that shows under *New this week* is fetched before its turn. A series you dropped or wrapped yourself is left alone. *Check for new issues* on a series does it right away.

What fails is left for a while before it is tried again, also after a restart: an hour for a series or the details of an issue, a few minutes for a cover or for a lookup in the timeline, which *Try again* does at once.

## Series pages

The card at the top of a series has a synopsis, folded behind the information button. It is the description its database has for the series. Many have none, and it is then the synopsis of the first issue, which costs one more request the first time. Each issue's own synopsis is in its window, folded under *Story and characters*.

## The timeline

A reading order for Marvel and DC from 2000 on, with a few older DC stories first, and for Valiant from its 2012 restart on, story by story and issue by issue. Each publisher has its own, picked by its logo. *Reading - Next* is the next issue of each thing you are reading. *Timeline - Next* is the first unread issue of the whole order, and only shows when it is another one. A wrapped series counts as read. A series has one status, shared with the library: starting a story puts the series of its next issue in the library as being read, and pausing it pauses the series. A series paused with nothing read goes back to *To read*. A dropped series is passed over, and skip leaves a story out of the order. The + in a story puts every series of it in the library without starting any. The field under the map finds stories by title, series, writer, year, universe or issue number, and a click on a line of the map shows that universe only. Any story can be edited: its title, notes, place, universe and issues. One that came with the app can go back to the original.

- Issues tick themselves off from your log, wherever you marked them read.
- A series you have never opened is looked up when its story comes up, one at a time. If it picked the wrong one, press *wrong series?* in the story.
- *Add a story*, the + beside the filters, puts your own entry in: choose a series, the issues (`1-6, 8`, or `12+` to keep up with new ones), and what it comes after. Its years and writers are filled in from the comics database.

The Marvel and DC orders come from `server/timeline-data.ts`, made by `scripts/timeline.cjs` from the data files of the *Timeline - Marvel and DC* artifact, plus the stories in `scripts/more.cjs` and `scripts/rated.cjs`. Valiant's is written by hand in `scripts/valiant.cjs`, and `node scripts/valiant.cjs server/timeline-valiant.ts` rebuilds it. Your own entries, corrections and skipped stories are in the database, so a new order leaves them alone.

## Recommendations

Top rated series from publishers other than Marvel, DC and Valiant, since 2000. Each publisher is headed by its logo and its count, then has a row of covers, best first, that scrolls sideways, with a line to drag under it, on screens without touch, while a mouse is over it; where there are more than ten, a button beside the heading, or one more place after the tenth cover, lays them all out. That button then folds the row again, and stays at the top of the screen with the logo. The library's shelves work the same way, and both are as you left them when you come back from a series. Publishers with only one or two series share the last row, *Discover more*, set apart by a line, with each publisher named under its cover. The three buttons show every series, those left to read or those you finished, and the find field looks through every publisher. A cover opens the series: the first time, the comics database is asked which one it is, and where it can't tell for sure you get the search instead. There, the score from critics leads to its reviews on Comic Book Roundup, and the star takes it off your list. *Series you removed*, at the end of the tab, puts one back. The list is `server/recommendations-data.ts`, as it stood on 31 December 2026. Its covers are Comic Book Roundup's, and so are the publishers' logos in `web/src/logos/publishers`, except those of AHOY, comiXology Originals, Scout and AWA: a cover is downloaded the first time it shows and kept in the database. Only what you removed is in your export.

## Where comics come from

**[Metron](https://metron.cloud)**, when Floppies has a login for it. It covers American comics and says of every series whether it is a run of issues or a collection, so search stays short. On your Metron account page, under *API Tokens*, make a token. On a computer, `cp .env.example .env`, put it in `METRON_TOKEN` and restart. On Cloudflare, `npx wrangler secret put METRON_TOKEN`. `METRON_USERNAME` and `METRON_PASSWORD` work too, but Metron plans to retire that.

Metron allows 20 requests a minute and 5,000 a day. A search costs one to four, a series two to four, and everything fetched is stored.

**[Grand Comics Database](https://www.comics.org)** otherwise. It covers the whole world, so there is more to filter out. It allows 30 requests an hour, or 2,000 a day with a free account in `GCD_USERNAME` and `GCD_PASSWORD`.

Series you added before you had Metron move to Metron's copy the next time they are opened or fetched again, with everything you read and skipped. If one issue you read is missing there, the series stays as it was.

## How it fits together

| Path | What it does |
| --- | --- |
| `server/metron.ts`, `server/gcd.ts` | The two comics databases, turned into the same shape (`server/source.ts`) |
| `server/client.ts` | How both are asked: one request at a time, retries, cache, limits |
| `server/ranking.ts` | Which search results are the series you meant |
| `server/comics.ts` | Search, series import and issue details |
| `server/timeline.ts` | The timeline, put together from `server/timeline/`: finds its issues in your log, what comes next, your own entries |
| `server/people.ts` | Characters, writers and artists of what you read, for the stats |
| `server/refresh.ts` | Fetches the series you follow again, for their new issues |
| `server/retries.ts` | What failed, and when it may be tried again |
| `server/recommendations.ts` | Which recommended series you removed or finished, and which series each one is |
| `server/recommendations-data.ts` | The recommended series, their scores and covers |
| `server/backup.ts` | The export, and restoring it |
| `server/covers.ts` | Downloads each cover once, then serves it from the database |
| `server/log.ts` | Your reading log, and what each change to it does to a series |
| `server/status.ts` | The statuses of a series, and how far you are with it |
| `server/overview.ts` | The statistics |
| `server/contract.ts` | What the server answers, as types the screen reads too |
| `server/app.ts` | HTTP routes, the same everywhere |
| `server/node.ts` | Floppies on a computer |
| `server/cloudflare.ts` | Floppies on Cloudflare: the password, and a Durable Object that holds the app and its SQLite database |
| `web/src` | React interface |
| `data/` | Your database. Back this folder up. |

- `reads` holds one row per reading, so rereads count. `series` and `issues` are a copy of the Grand Comics Database and can be refreshed without touching what you read.
- Search first shows every series with the title you typed, then annuals, spin-offs and one-shots on request. Collections, promotional copies and other countries' reprints are left out, judged from how that database describes them (`server/ranking.ts`). In languages other than English only plain collections are, because many originals there are books.
- The characters, writers and artists on the Statistics page are only on each issue's own page, so Floppies fetches those of the issues you read in the background, ten a minute, and keeps them (`people`). Characters are counted for issues from Metron only. Artists are those who drew the pages, without inkers, colourists and covers.
- Cover links are signed and expire. When one has, the series is fetched again for new links.
- A series is *Wrapped* when nothing is left to read, or when you say so. Wrapping never touches its issues. Pressing play goes back to Reading, even with every issue read, for a series you are up to date with.
- On a computer there is no login. The server listens on that computer only, unless you change `HOST`.
- A Durable Object rather than D1: its SQLite answers without waiting, so both places run the same code, and a single copy keeps requests to the comics database spaced out.

Comics data is CC BY-SA 4.0. Cover art belongs to its publishers and is stored here for personal use, so don't publish them.
