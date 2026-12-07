# =============================================================================
# ICON-LIBRARY
# Static site + small API (buy me a coffee) served by Node.js
# =============================================================================

FROM node:24-slim

# Apply Debian security updates
RUN apt-get update \
 && apt-get upgrade -y \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Production dependencies (PostgreSQL driver and the SVG→PNG renderer for
# moderation previews), from the lock file
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# Application source code (tests/server.test.mjs checks that every file the
# server loads is listed here)
COPY --chown=node:node scripts/server.js scripts/coffee.js scripts/db.js scripts/iconlibrary.js scripts/reports.js scripts/preview.js scripts/homeLang.js scripts/version.js scripts/svgSafe.js scripts/indexnow.js scripts/reviews.js scripts/oauth.js scripts/cache.js scripts/searchMisses.js scripts/synonymLearning.js scripts/iconIndex.js scripts/catalog.js scripts/csp.js scripts/admin.html ./scripts/
# Database migrations, applied on start-up when PG_HOST is set
COPY --chown=node:node migrations/ ./migrations/
COPY --chown=node:node public/ ./public/

# Version in the footer: the commit being built (from the few .git files that
# .dockerignore lets through) and the build date. package.json is there only so
# the COPY works when the build context has no .git at all.
COPY package.json .gi[t] /tmp/git/
RUN node scripts/version.js --write /app/version.json /tmp/git && rm -rf /tmp/git

# Switch to non-root user
USER node

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

EXPOSE 3000

# Healthy while the server answers and the start-up database checks passed:
# a pending migration or a missing GRANT gives 503 (the slim image has no
# curl/wget)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "scripts/server.js"]
