# Exit B

Exit B turns a photo of the evacuation map on a wall into directions out, and finds another way when yours is blocked.

## Run it

You need Node 22 or newer and a [Gemini API key](https://aistudio.google.com/apikey).

```bash
npm install
cp .env.example .env.local   # then paste your key after GEMINI_API_KEY=
npm run dev
```

## Test how well Gemini reads signs

```bash
npm run get-signs   # download 15 photos of real signs into test-signs/
npm run models      # list the models your key can call
npm run signs       # read every photo and draw the routes
```

Open `results/index.html` to compare them. Each photo shows the right answer, the route the app would give in green, and its backup in orange for when that exit is blocked. It also shows how long each reading took and what it would cost on the paid tier.

The 15 photos and their answers are listed in `scripts/test-set.json`, and credited in [CREDITS.md](CREDITS.md). You can add your own photos to `test-signs/` too (HEIC, JPEG, PNG or WebP). HEIC needs macOS.

`npm run signs` takes these options after `--`:

| Option | Default | What it does |
|---|---|---|
| `--models a,b` | `gemini-3.5-flash-lite,gemini-helium` | Models to compare. Add a thinking level after `@`, like `gemini-helium@low` |
| `--only photo.heic` | all photos | Read one photo |
| `--delay 5` | `5` | Seconds between calls |
| `--resolution ultra_high` | `high` | Image detail sent to Gemini |

Readings are saved, so running it again costs nothing unless the photo, prompt or options change.

## Checks

```bash
npm test
npm run typecheck
npm run lint
```
