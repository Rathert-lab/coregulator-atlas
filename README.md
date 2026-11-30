# Coregulator Atlas

Interactive exploration of coregulator dependencies across five
transcriptional effector screens in human K562 cells, with an additional LSD1
comparison to a published RNAi screen in mouse NIH-3T3 cells.

The application includes gene-level networks, filterable quantile-normalized
scores, individual K562 sgRNA evidence, NIH-3T3 shRNA evidence, guide sequences,
and downloadable analysis tables.

## Development

Requires Node.js `>=22.13.0`.

```bash
npm install
npm run build
npm test
```

## GitHub Pages release

The GitHub Pages deployment is a public static release. It opens the atlas
directly without a reviewer landing page or browser-side password check.

## Optional Worker access control

For a restricted Worker deployment, all routes and data files can be protected
at the Worker boundary. Configure these values as encrypted deployment secrets:

- `REVIEWER_PASSWORD`: the shared reviewer password.
- `REVIEWER_SESSION_SECRET`: a long random value used to sign one-day HttpOnly
  session cookies.

Do not commit either value to GitHub or expose them as browser environment
variables.

## Public Worker release

After manuscript acceptance, set the deployment variable
`PUBLIC_RELEASE=true` and redeploy. This bypasses the reviewer gate without
changing the analysis or data files. The repository visibility can be changed
from private to public independently.

## Data provenance

The K562 network uses quantile-normalized gene-level LFC values calculated
across the five supplied effector screens. Guide-level K562 values retain their
source LFCs and p-values. The NIH-3T3 LSD1 dataset is derived from the associated
published RNAi screen.
