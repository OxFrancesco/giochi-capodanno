# Giochi di Capodanno

Seven drinking games for a New Year's Eve party, in 3D, one phone each, in Italian and English. Nothing to install: one
person opens a room and the others scan a code. Drinks are sips, water counts, and whoever just drank gets a rest.

![Four phone screens: the hand-drawn board, a square being rewritten, a rule for one card, and a game of Drunks in Italian](docs/screens.webp)

Live at https://play.oddofrancesco.com, as the Cloudflare Worker `giochi-capodanno`.

- `src/shared` the two boards, the messages between phone and server, and what people can change
  - `i18n.ts` every word, in both languages. The server says what happened, and each screen puts it in its own language
  - `bottle.ts` the questions and dares of the bottle
  - `mods.ts` house rules: custom squares, Drunks and Battle Shots settings. `style.ts` pieces, cards and drinks
- `src/game` the rules, with no I/O. `bot.ts` plays for the computer, `replay.ts` plays a finished game again
- `src/server/worker.ts` one Durable Object per room, asleep between moves, and one per signed-in person
- `src/server/auth.ts` signing in with WorkOS, for browsers and for the terminal
- `src/client/App.ts` the interface, in Effect UI. `ui/rules.ts` is the panel for house rules
- `src/client/gpu` the renderer: WebGPU, and WebGL2 for phones without it. The race and the duel have a second way of
  being lit (`rich-*.ts`): materials, reflections of the sky, and glow
- `src/client/models` the 3D models, surfaces and sky of those two games, 3.4 MB fetched only when one of them starts
- `assets` where they come from. Everything is made by code, in Blender and numpy: `bash assets/make.sh`
- `src/client/scenes` the tables, the race, the duel, the lobby and the turntable for choosing a style. `faces.ts` gives
  everyone eyes
- `src/client/motion` what the race and the duel are made of: the gyroscope, the roads, how a kart drives, how a swing is
  found, sounds and music. Nothing is downloaded: every sound is made on the phone
- `src/client/ui/cards.ts` the cards of Drunks, drawn once for the hand and the 3D table. In the code, in rooms and in saved
  rules the game keeps its first id, `uno`
- `src/cli` the terminal version
- `cloudflare.config.ts` the Worker, its domain, its settings and its Durable Objects
- `race` an experiment with its own server: the kart race again, bigger and written in Blood. It isn't part of the site

The host can add up to 11 computer players in the lobby, easy, medium or hard, so one person alone can play everything. The
room itself plays for them, by the same rules: `src/game/bot.ts` for the games with turns, `racers.ts` and `duelists.ts`
for the race and the duel. They never drink.

Up to 30 players a room. The boards use two dice above 8 players, or whatever the host picks. A room and its finished
games stay for 30 days after the last move.

For a TV, open `/tv` on it: it makes a room and shows a code to scan. The browser of a TV gets there from the plain address
too. OK on the remote fills the screen and turns the sound on.

A room link is the code: `/BKQT` to play, `/BKQT/tv` to show a room that already exists, `?lang=en` for a TV in English.

Whoever opens a room is its host, and if they are away for more than 30 seconds someone else looks after it until they come back, even if they left the room. An empty room stays open for 3 hours.

## The bottle

In Spin the Bottle, you spin a 3D bottle, and whoever it points at picks truth or dare, does it or passes for a drink, then spins next. Questions and dares don't repeat until all of them have come up, and the bottle picks a computer player only when no other person is at the table.

The host picks any mix of calm, funny, spicy and kisses cards in the lobby or during play. Rooms start with calm and funny. New Year cards only appear from 20 December to 10 January. In the rules, people write up to 60 truths and dares, saved with house rules. About every third card is theirs until all come up.

## Moving the phone

![The drivers at the start of a race, a kart behind another one, a duel on a slice of lime, and the winner under confetti](docs/motion.webp)

**Turbo Spritz** is a kart race in space. The phone is the steering wheel, and everyone races on their own screen. **Touché**
is a duel: two people face each other, each phone is a glowing cocktail stick, and a hit pushes the other one towards the
edge of a slice of lime.

- iPhones ask before giving the gyroscope to a page. Brave blocks it: Settings, Site settings, Motion sensors. A phone
  without it steers and swings with a finger, and a computer with the arrow keys, Shift and the space bar
- Each phone moves its own kart and its own blade, and tells the others about 15 times a second. The room passes that on
  without keeping it. It only keeps who started, who crossed the line and who was hit, so replays show the results
- Music plays on the TV and on the host's phone. Anyone can switch it on or off in the list of players

## House rules

The host changes them in the lobby. They save themselves: on the phone for a guest, in the account after signing in.
On the boards every square can be rewritten except the first and the last. After sending the same player back 10 times,
custom squares let them through, so every board can be finished.

## In the terminal

```sh
curl -fsSL https://play.oddofrancesco.com/cli | sh   # needs Node 22
giochi                      # a menu
giochi new                  # a room, with a link for the phones
giochi solo drunks --bots 3 --level 3 # alone, without a network, against hard ones
giochi replay BKQT          # any finished game of a room, move by move
giochi rules show > mine.json && giochi rules save mine.json "Mine" && giochi rules use Mine
```

It keeps everything in `~/.giochi`. Set `GIOCHI_SERVER` to use another server.

## Signing in

The WorkOS project is "Giochi". Only its client ID is needed, in `cloudflare.config.ts`: the exchange uses PKCE, so there
is no WorkOS secret. Without a client ID the site hides signing in and everybody plays as a guest. `SESSION_SECRET` signs
the game's own cookie, and changing it signs everybody out.

## Hosting your own

It runs on Cloudflare Workers. Change these to yours:

- `cloudflare.config.ts`: the Worker's name, its domain and the WorkOS client ID. An empty client ID turns signing in off
- `SITE` for `scripts/release.sh`, and the address in `public/cli` and `src/cli/main.ts`

For sign-in, add `https://your-domain/auth/callback` to the redirect URIs in WorkOS. The first release needs a file with
`SESSION_SECRET=` and a long random value, passed as `SECRETS_FILE`. Keep that file out of git.

## Working on it

```sh
bun install
bun run build        # the terminal version, then .cloudflare/output and the types for the server
bun run typecheck    # after a build
bun run test         # the rules, over thousands of random games
CLOUDFLARE_ACCOUNT_ID=... bash scripts/release.sh "What changed"   # needs a `cf auth login`
```

Use `scripts/release.sh`, not a plain `cf deploy`: for a minute or two Cloudflare mixes the old and new version, and the
script keeps the page working meanwhile. It needs `.cloudflare/live`, a copy of what is online now.

`cf build --mode test` and `npx vite preview --mode test` run it on a machine, with `test/e2e/workos.mjs` standing in for
WorkOS. The checks in `test/e2e`: `full.mjs` (a whole game, start to finish, in either language, with any number of phones),
`rules.mjs` (house rules, languages, accounts), `server.mjs`, `cli.mjs`, `room.mjs`, `skip.mjs`, `draw.mjs`, `follow.mjs`,
`styles.mjs`, `party.mjs`, `phones.mjs` and `look.mjs`. For the race and the duel, `motion.mjs` tilts and swings real pages,
and `crowd.mjs` fills a room with 30. `home.mjs` goes through every way in from the front page, `back.mjs` through
leaving, coming back and changing language, `bottle.mjs` plays the bottle, `cards.mjs` tries its moods and
people's own cards, `still.mjs` checks that nothing in the lobby moves by itself, and `update.mjs`
puts a new version online in the middle of a game.

## License

The code is [MIT](LICENSE). The fonts in `src/client/fonts` are Inter, IBM Plex Mono and Patrick Hand, cut down to the
letters used here, each under the SIL Open Font License (the texts are next to them).

The squares of the two boards come from paper drinking games that go around at parties. The cards of Drunks are drawn for
this project, and it has nothing to do with the makers of any other card or board game.
