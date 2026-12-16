# humanutility
Humanutility is a nice friendly app that lets you not have to google those utility apps that are a pain to use like background removers and image resizers

## Background remover

Upload a PNG, JPEG or WebP (up to 50 MB), click **Remove background**, check the
preview, and download a transparent PNG at the original width and height.

Background removal runs entirely in the browser: MODNet (Apache-2.0,
[ZHKKKe/MODNet](https://github.com/ZHKKKe/MODNet)) in a Web Worker on
onnxruntime-web. Images are never uploaded, and the page contacts no other
host: this server serves the page, the runtime and the model
(`/models/modnet.onnx`, about 26 MB, downloaded on first use and pinned by
hash in `model-pin.json`), and `/healthz`.

### Model review date

`model-pin.json` holds the model's pinned `sha256` and `reviewBy`, the date the
pin is next due for review. The build (`scripts/copy-model.mjs`) checks only the
hash, and a mismatch fails it. Neither the build nor the server ever reads the
date, so the site keeps serving whatever it is; a test fails if anything under
`server/` or `dist-server/` mentions it.

`scripts/model-review-reminder.mjs` acts on the date. Once `reviewBy` is today
or earlier, it opens one issue labelled `model-review` on the repository, naming
the model, its hash and the date, unless an open issue already carries that
label (or the issue's hidden `<!-- model-review sha256=… -->` marker). Otherwise
it logs the days left. It is meant to run daily from a scheduled GitHub Actions
workflow, `.github/workflows/model-review-reminder.yml`, that has
`permissions: issues: write` and uses the workflow's own `GITHUB_TOKEN`. To run
it by hand, use the workflow's **Run workflow** button, or:

```sh
GITHUB_TOKEN=… GITHUB_REPOSITORY=save-the-world-org/humanutility node scripts/model-review-reminder.mjs
```

To stop the reminders, review the model and move `reviewBy` forward (and update
`sha256` if the weights change) in a pull request. Closing the reminder without
moving the date lets the next daily run open a new one.

## Make square

Click **Make square** to place the image, unscaled, in the center of a
transparent square whose side is the image's larger dimension (a 400 × 100 logo
becomes 400 × 400), so wide logos fit avatar boxes. If the background has been
removed, the square uses the transparent result. **Download PNG** then saves
`<name>-square.png`.

## Background colour or image

Under **Background**, pick a colour from the palette (Midnight, Slate, Snow,
Sand, Coral, Sunflower, Mint, Ocean, Lavender, Forest) or choose an image (PNG,
JPEG or WebP, up to 50 MB; it is scaled to cover the canvas). The preview shows
the latest result (square, cut-out or original) over that background at the
same size, and **Download PNG** saves `<name>-bg-<colour>.png`,
`<name>-bg-image.png`, or `<name>-square-bg-<colour>.png`. Pick **None** to go
back to a transparent PNG.

## Marketing pack

**Download marketing pack** saves `<name>-marketing-pack.zip` with one PNG per
format, named `<name>-<format>-<width>x<height>.png`. The logo (the cut-out if
the background was removed, otherwise the uploaded image) is scaled to fit,
centred, inside each format's safe area, over the chosen background (Midnight
if none is chosen):

| Format | Size | Logo safe area |
|---|---|---|
| `desktop-wallpaper` | 1920 × 1080 | 960 × 540 |
| `desktop-wallpaper-4k` | 3840 × 2160 | 1920 × 1080 |
| `youtube-banner` | 2560 × 1440 | 1546 × 423 (visible on all devices) |
| `social-square` | 1080 × 1080 | 720 × 720 |

## Layout

- `index.html`, `src/` – Vite + TypeScript front end
- `server/` – Express server that serves `dist/` and `GET /healthz`, with security headers
- `chart/` – Helm chart (Deployment, Service, optional Ingress; probes on `/healthz`)
- `project.toml` – buildpack settings for kpack (no Dockerfile)
- `model-pin.json`, `scripts/` – the model's pinned hash and review date, the build's model copy, and the review reminder

## Develop

Requires Node 22.

```sh
npm ci
npm run dev        # Vite dev server
npm run lint       # type-check front end and server
npm test           # Vitest unit tests (validation, image helpers, server, scripts)
npm run build      # builds dist/ and dist-server/
npm start          # serves the build on $PORT (default 8080)
npm run verify     # lint, test, build and helm lint
```

## Deploy

kpack builds the image with the Node.js buildpack: it runs `npm ci`, then
`npm run build` (set by `BP_NODE_RUN_SCRIPTS` in `project.toml`), and launches
`npm start`. The Helm chart in `chart/` runs it on port 8080 with readiness and
liveness probes on `/healthz`; the pipeline sets `image.repository` and
`image.tag`, and the platform sets the ingress host.

```sh
helm lint chart/
helm template humanutility chart/
```
