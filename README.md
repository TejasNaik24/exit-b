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

Put photos of evacuation maps in `test-signs/` (HEIC, JPEG, PNG or WebP), then:

```bash
npm run models   # list the models your key can call
npm run signs    # read every photo with every model
```

Open `results/index.html` to compare them. HEIC photos need macOS.

`npm run signs` takes these options after `--`:

| Option | Default | What it does |
|---|---|---|
| `--models a,b` | `gemini-3.5-flash-lite,gemini-3.8-flash,gemini-helium` | Models to compare |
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
