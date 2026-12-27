#!/usr/bin/env bash
# Deploy the Q-Platform demo to Google Cloud Run. Run it from the qready folder, in Cloud Shell
# or anywhere gcloud is signed in:   bash deploy/cloudrun.sh YOUR-PROJECT-ID [REGION]
# The region defaults to europe-west2 (London). Run it again to update; the service keeps its address.
set -euo pipefail
PROJECT=${1:?usage: bash deploy/cloudrun.sh YOUR-PROJECT-ID [REGION]}
REGION=${2:-europe-west2}
SERVICE=q-platform
[ -f Dockerfile ] && [ -d qready/web/app ] || { echo "run this from the qready folder" >&2; exit 1; }

gcloud config set project "$PROJECT" >/dev/null
echo "Turning on Cloud Run, Cloud Build and Artifact Registry (once per project)..."
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# The app answers only on its own address. On the first deploy that address is not known yet, so it
# starts with a placeholder and is told its real address once Cloud Run has assigned it.
HOST=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)
HOST=${HOST#https://}
echo "Building and deploying (about 5 minutes)..."
gcloud run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --max-instances 1 --memory 1Gi --set-env-vars "PUBLIC_HOST=${HOST:-pending.invalid}" --quiet

URL=$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')
if [ "${URL#https://}" != "$HOST" ]; then
  gcloud run services update "$SERVICE" --region "$REGION" --update-env-vars "PUBLIC_HOST=${URL#https://}" --quiet
fi
for i in 1 2 3 4 5 6; do
  if curl -fsS "$URL/api/health" >/dev/null 2>&1; then echo; echo "Live: $URL"; exit 0; fi
  sleep 5
done
echo "Deployed to $URL, but it did not answer yet; check: gcloud run services logs read $SERVICE --region $REGION" >&2
exit 1
