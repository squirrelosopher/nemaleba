#!/usr/bin/env bash
set -euo pipefail

# Where the site is served, for the steps that need it: the collector writes the sitemap
# from it, the build derives the base path from it, and notify polls it to see whether the
# deployment is live yet.
#
# A repository publishes to https://<owner>.github.io/<repo> unless it is told otherwise,
# so that is the default and the SITE_ORIGIN variable is the override a custom domain
# needs. Left to a bare variable this failed as `Invalid URL` on an empty string.
origin="${CONFIGURED:-https://${GITHUB_REPOSITORY_OWNER}.github.io/${GITHUB_REPOSITORY#*/}}"
origin="${origin%/}"
base="$(node -p "new URL('${origin}').pathname.replace(/\/$/, '')")"

{
  echo "SITE_ORIGIN=${origin}"
  echo "BASE_PATH=${base}"
  echo "PUBLIC_BASE_PATH=${base}"
  echo "PUBLIC_SITE_ORIGIN=${origin}"
} >> "${GITHUB_ENV}"

echo "serving from ${origin}, base '${base}'"
