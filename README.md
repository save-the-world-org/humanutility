# humanutility
Humanutility is a nice friendly app that lets you not have to google those utility apps that are a pain to use like background removers and image resizers

## Background remover

Upload a PNG, JPEG or WebP (up to 50 MB), click **Remove background**, check the
preview, and download a transparent PNG at the original width and height.

Background removal runs entirely in the browser with
[`@imgly/background-removal`](https://github.com/imgly/background-removal-js).
Images are never uploaded: the server only serves the built page and `/healthz`.
On first use the browser downloads the model files (tens of MB) from
`staticimgly.com`.

## Make square

Click **Make square** to place the image, unscaled, in the center of a
transparent square whose side is the image's larger dimension (a 400 × 100 logo
becomes 400 × 400), so wide logos fit avatar boxes. If the background has been
removed, the square uses the transparent result. **Download PNG** then saves
`<name>-square.png`.

## Layout

- `index.html`, `src/` – Vite + TypeScript front end
- `server/` – Express server that serves `dist/` and `GET /healthz`, with security headers
- `chart/` – Helm chart (Deployment, Service, optional Ingress; probes on `/healthz`)
- `project.toml` – buildpack settings for kpack (no Dockerfile)

## Develop

Requires Node 22.

```sh
npm ci
npm run dev        # Vite dev server
npm run lint       # type-check front end and server
npm test           # Vitest unit tests (validation, image helpers, server)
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
