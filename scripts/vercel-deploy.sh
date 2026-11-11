#!/usr/bin/env bash
set -euo pipefail

if [ -z "${VERCEL_TOKEN:-}" ]; then
  echo "ERROR: VERCEL_TOKEN environment variable is not set."
  echo "Set VERCEL_TOKEN and re-run."
  exit 1
fi

echo "Building frontend..."
cd frontend
npm install --legacy-peer-deps
npm run build
cd ..

echo "Deploying to Vercel..."
npx vercel --prod --confirm --token "$VERCEL_TOKEN"

echo "Deployment finished."
