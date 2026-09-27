#!/bin/sh

set -eu

# Apply forward-only migrations before the API accepts traffic. Keeping this
# in the image command avoids relying on Render's command-string parsing and
# preserves the safe invariant that a failed migration prevents API startup.
node /repo/packages/database/node_modules/prisma/build/index.js migrate deploy \
  --schema /repo/packages/database/prisma/schema.prisma

exec node /repo/apps/api/dist/main.js
