# Hosting the Q-Platform demo

The image runs the Q-Console, its API, Q-Scan on a fixed sample estate, and Q-Lab. It suits any
container host that gives you HTTPS and a public host name: Google Cloud Run, Azure Container Apps,
AWS App Runner, Render or Fly.io. Pick a UK or EU region (for example London) to match the
data-residency promise in the strategy.

## Build and try it locally

```bash
docker build -t q-platform .
```

```bash
docker run -p 8080:8080 -e PUBLIC_HOST=localhost q-platform
```

Open http://localhost:8080/#scan and http://localhost:8080/#lab.

## Settings

| Variable | What it does |
| --- | --- |
| `PUBLIC_HOST` | Required. The host name visitors use, such as `demo.example.com`; comma-separate several. Requests naming any other host are refused. |
| `PORT` | The port to listen on; 8080 by default. Most hosts set it for you. |

The host's health check should use `/healthz`, which answers any host name.

Most hosts give the service its address only after the first deploy. Deploy once with a placeholder
`PUBLIC_HOST`, read the address the host assigned, then set `PUBLIC_HOST` to it and deploy again.

## What a visitor can and cannot do

- Scan only the three sample folders baked into the image: `payments-gateway`, `web-edge` and
  `web-edge-fixed`. All of them are fictional; none holds a key.
- Run Q-Lab with up to 40 handshakes per cell.
- Make at most 6 scans or lab runs a minute between all visitors (`--writes-per-minute`).
- The newest 50 scans and lab runs are kept (`--keep`); older ones are deleted.
- No live endpoint is ever probed, no code snippet is kept, and no server path is shown.

## Things to know

- Run one instance. The write limit and the stored scans belong to the instance, so several instances
  would each allow 6 writes a minute and each show different scans.
- Storage is the container's own disk. A restart clears the scans and makes a new collector key, so
  signatures from before the restart are made with a key that no longer exists. That is fine for a
  demo; a customer service needs a persistent volume and a managed key.
- Q-Lab times are the computing cost on the host's CPU over loopback, with no network delay. They vary
  with the host's machine size and with other visitors.
- The page loads its fonts from Google Fonts; nothing else leaves the container.
