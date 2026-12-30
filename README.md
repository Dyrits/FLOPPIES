# Floppies

## About

A reading log for comics that ignores editions. Everything is recorded issue by issue. Omnibuses and trades never show up: you mark the issues, whatever they were bound in.

## Getting Started

Needs Node 22.18 or later.

### On your computer

```sh
npm install
npm start
```

Then open http://localhost:4747. It works without an account, but comics are much better with one: see *Where comics come from*. `npm run dev` reloads as you edit. `npm test` runs against a stand-in service, so it works offline.

### On Cloudflare

The free plan is enough. Nothing has to be created beforehand: the database comes with the first deploy.

```sh
npm install
npx wrangler login
npm run deploy                               # prints the address
npx wrangler secret put LONGBOX_PASSWORD     # 12 characters or more, asked for when you open Floppies
npx wrangler secret put METRON_TOKEN         # see below
```

Until the password is set, Floppies shows nothing but a notice. Changing it signs every device out.

Later versions go out with `npm run deploy`, and your log stays. *Export everything* on the Stats page downloads it: do that now and then, as a backup. `npm run test:cloudflare` runs the tests in Cloudflare's runtime. To try that runtime on your computer, put `LONGBOX_PASSWORD` in `.env` and run `npm run dev:cloudflare`.

The log on your computer and the one on Cloudflare are separate.

The app was first called Longbox. The worker is now `floppies`, but `LONGBOX_PASSWORD` and `data/longbox.db` keep the old name, and so does the Durable Object class: the log lives with this worker, so changing `name` in `wrangler.jsonc` would start a second app with an empty log.

### Automatic deployment

Every push to `main` deploys on its own: `.github/workflows/deploy.yml` installs, typechecks, runs the tests, then runs `npm run deploy`. A failing test stops the deploy before anything reaches Cloudflare.

It needs two repository secrets, in *Settings → Secrets and variables → Actions*:

- `CLOUDFLARE_API_TOKEN`: an API token with *Workers Scripts: Edit* and *Account Settings: Read* on the account.
- `CLOUDFLARE_ACCOUNT_ID`: the account's ID, on the right-hand side of the Workers overview.

`LONGBOX_PASSWORD` and `METRON_TOKEN` are not repository secrets: they are worker secrets, set once with `npx wrangler secret put` as above, and they stay on Cloudflare. Nothing about your log is in the repository either.

## Your data

Floppies keeps no catalogue of its own to look after. The database (`data/longbox.db` on a computer) holds your reading log, and a copy of the series and covers you opened. The copy can be fetched again, your log can't, so back it up.

## Usage

### The timeline

A reading order for Marvel and DC from 2000 to now, story by story and issue by issue. *Reading - Next* is the next issue of each thing you are reading. *Timeline - Next* is the first unread issue of the whole order, and only shows when it is another one. Series you paused, dropped or wrapped are left out. In a story, play puts it on top and pause takes it off.

- Issues tick themselves off from your log, wherever you marked them read.
- A series you have never opened is looked up when its story comes up, one at a time. If it picked the wrong one, press *wrong series?* in the story.
- *Add a story* puts your own entry in: choose a series, the issues (`1-6, 8`, or `12+` to keep up with new ones), and what it comes after. Its years and writers are filled in from the comics database.

The order comes from `server/timeline-data.ts`, made by `scripts/timeline.cjs` from the data files of the *Timeline - Marvel and DC* artifact. Your own entries, corrections and skipped stories are in the database, so a new order leaves them alone.

### Where comics come from

**[Metron](https://metron.cloud)**, when Floppies has a login for it. It covers American comics and says of every series whether it is a run of issues or a collection, so search stays short. On your Metron account page, under *API Tokens*, make a token. On a computer, `cp .env.example .env`, put it in `METRON_TOKEN` and restart. On Cloudflare, `npx wrangler secret put METRON_TOKEN`. `METRON_USERNAME` and `METRON_PASSWORD` work too, but Metron plans to retire that.

Metron allows 20 requests a minute and 5,000 a day. A search costs one to four, a series two to four, and everything fetched is stored.

**[Grand Comics Database](https://www.comics.org)** otherwise. It covers the whole world, so there is more to filter out. It allows 30 requests an hour, or 2,000 a day with a free account in `GCD_USERNAME` and `GCD_PASSWORD`.

Series you added before you had Metron move to Metron's copy the next time you open them, with everything you read and skipped. If one issue you read is missing there, the series stays as it was.

## How it fits together

| Path | What it does |
| --- | --- |
| `server/metron.ts`, `server/gcd.ts` | The two comics databases, turned into the same shape (`server/source.ts`) |
| `server/client.ts` | How both are asked: one request at a time, retries, cache, limits |
| `server/ranking.ts` | Which search results are the series you meant |
| `server/comics.ts` | Search, series import and issue details |
| `server/timeline.ts` | The timeline: finds its issues in your log, what comes next, your own entries |
| `server/covers.ts` | Downloads each cover once, then serves it from the database |
| `server/app.ts` | HTTP routes, the same everywhere |
| `server/node.ts` | Floppies on a computer |
| `server/cloudflare.ts` | Floppies on Cloudflare: the password, and a Durable Object that holds the app and its SQLite database |
| `web/src` | React interface |
| `data/` | Your database. Back this folder up. |

- `reads` holds one row per reading, so rereads count. `series` and `issues` are a copy of the Grand Comics Database and can be refreshed without touching what you read.
- Search first shows every series with the title you typed, then annuals, spin-offs and one-shots on request. Collections, promotional copies and other countries' reprints are left out, judged from how that database describes them (`server/ranking.ts`). In languages other than English only plain collections are, because many originals there are books.
- Cover links are signed and expire. When one has, the series is fetched again for new links.
- A series is *Wrapped* when nothing is left to read, or when you say so. Wrapping never touches its issues. Pressing play goes back to Reading, even with every issue read, for a series you are up to date with.
- On a computer there is no login. The server listens on that computer only, unless you change `HOST`.
- A Durable Object rather than D1: its SQLite answers without waiting, so both places run the same code, and a single copy keeps requests to the comics database spaced out.

Comics data is CC BY-SA 4.0. Cover art belongs to its publishers and is stored here for personal use, so don't publish them.
