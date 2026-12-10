# syntax=docker/dockerfile:1
#
# VergissMeinNicht production image (docs/admin/deployment.md, steps.md 10.1).
# One process: the Fastify server serving the API and the built web app. Runs as the unprivileged
# `node` user; all persistent data lives in /data. No secrets are baked in: configuration and
# secrets are injected at runtime (environment or *_FILE Docker secrets).

# Node 24.22.2 includes the October 2026 Brotli/DNS/TLS fixes and the follow-up regression fix.
# Pinned by digest; Dependabot (docker ecosystem) proposes updates.
ARG NODE_IMAGE=node:24.22.2-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c

# Patch APT before any other package installation (CVE-2026-109518). HTTPS also protects the
# bootstrap download while the pinned base still contains the vulnerable APT implementation.
FROM ${NODE_IMAGE} AS patched-base
# Slim has no system CA bundle yet. Bootstrap HTTPS with the pinned Node binary's bundled public
# roots, then install Debian's normal maintained CA bundle alongside the APT fix. No TLS bypass.
RUN mkdir -p /etc/ssl/certs \
  && node -e 'require("node:fs").writeFileSync("/etc/ssl/certs/ca-certificates.crt", require("node:tls").rootCertificates.join("\n") + "\n")' \
  && sed -i 's|http://deb.debian.org|https://deb.debian.org|g; s|http://security.debian.org|https://security.debian.org|g' /etc/apt/sources.list.d/debian.sources \
  && apt-get -o Acquire::Retries=0 -o APT::Update::Error-Mode=any update \
  && apt-get -o Acquire::Retries=0 install -y --no-install-recommends apt libapt-pkg6.0 ca-certificates \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' apt)" ge 2.6.2 \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libapt-pkg6.0)" ge 2.6.2 \
  && rm -rf /var/lib/apt/lists/*

# ---- Toolchain: pnpm and what better-sqlite3 needs if no prebuilt binary is available.
FROM patched-base AS toolchain
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@12.6.0
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY patches patches
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/application/package.json packages/application/
COPY packages/auth/package.json packages/auth/
COPY packages/database/package.json packages/database/
COPY packages/domain/package.json packages/domain/
COPY packages/email/package.json packages/email/
COPY packages/import-export/package.json packages/import-export/
COPY packages/media/package.json packages/media/
COPY packages/notifications/package.json packages/notifications/
COPY packages/outbound/package.json packages/outbound/
COPY packages/permissions/package.json packages/permissions/
COPY packages/realtime/package.json packages/realtime/
COPY packages/ui/package.json packages/ui/
COPY packages/weather/package.json packages/weather/

# ---- OCR language data (16.9, HT9): English, German, Italian from tessdata_best, pinned to one
# commit and verified by SHA-256 while building — the running server never downloads anything.
FROM toolchain AS tessdata
COPY packages/media/scripts/fetch-tessdata.ts packages/media/scripts/
RUN node packages/media/scripts/fetch-tessdata.ts /tessdata

# ---- Web build: all dependencies, then the static bundle.
FROM toolchain AS web
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages packages
RUN pnpm --filter @vergissmeinnicht/web build

# ---- Runtime dependencies of the server only (no dev tools, no React/Vite).
FROM toolchain AS server-deps
RUN pnpm install --frozen-lockfile --prod --filter "@vergissmeinnicht/server..."
# Better Auth declares optional peer dependencies (drizzle-kit, vitest, React, …) that pnpm links from
# the development workspace; the server never loads them. They and their build tooling are removed
# from the runtime tree, and better-sqlite3 keeps only the prebuilt binary of this platform (its
# sources are only needed to compile). deploy/smoke-test.sh starts the image to prove nothing needed
# at runtime was removed (CI).
RUN cd node_modules/.pnpm \
  && rm -rf vitest@* @vitest+* vite@* rolldown@* @rolldown+* esbuild@* @esbuild+* @esbuild-kit+* \
    drizzle-kit@* @drizzle-team+brocli@* lightningcss@* lightningcss-* postcss@* @oxc-project+* \
    react@* react-dom@* scheduler@* @types+* tsx@* get-tsconfig@* resolve-pkg-maps@* \
    picomatch@* chai@* assertion-error@* tinybench@* tinyexec@* why-is-node-running@* expect-type@* \
  && cd better-sqlite3@*/node_modules/better-sqlite3 \
  && find prebuilds -type f ! -name "linux-$(node -p process.arch).node" -delete \
  && rm -rf deps src build \
  && cd /app/node_modules/.pnpm/tesseract.js-core@*/node_modules/tesseract.js-core \
  && find . -maxdepth 1 -name 'tesseract-core*' ! -name 'tesseract-core-simd-lstm.js' ! -name 'tesseract-core-simd-lstm.wasm' -delete
# Licence notices of exactly this runtime tree (sharp's libvips binaries include LGPL-3.0 libraries;
# their texts are in /usr/share/common-licenses of the base image). Served nowhere; shipped in /app.
COPY deploy/server-notices.ts deploy/
RUN node deploy/server-notices.ts node_modules/.pnpm > third-party-notices-server.txt \
  && grep -q '@img/sharp-libvips-linux' third-party-notices-server.txt

# ---- Runtime image.
FROM patched-base AS runtime
# The pinned Node image predates Bookworm security updates of PCRE2 (CVE-2026-103111) and Perl
# (perl-base; CVE-2026-13221, -8376, -42496, -42497, -48962, -57432, -57433), PAM (CVE-2025-6020),
# Zstandard (CVE-2026-124851), zlib (CVE-2026-85091), glibc (DLA-4975-1) and util-linux
# (DLA-4976-1). Use Debian's signed repositories and require the fixed versions.
RUN apt-get update \
  && apt-get install -y --only-upgrade --no-install-recommends \
    libpcre2-8-0 perl-base libpam-modules libpam-modules-bin libpam-runtime libpam0g libzstd1 zlib1g \
    libc6 libc-bin bsdutils libblkid1 libmount1 libsmartcols1 libuuid1 mount util-linux util-linux-extra \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libpcre2-8-0)" ge 10.42-1+deb12u2 \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' perl-base)" ge 5.36.0-7+deb12u4 \
  && for package in libpam-modules libpam-modules-bin libpam-runtime libpam0g; do \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "$package")" ge 1.5.2-6+deb12u3 || exit 1; \
  done \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' libzstd1)" ge 1.5.4+dfsg2-5+deb12u1 \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' zlib1g)" ge 1:1.2.13.dfsg-1+deb12u1 \
  && for package in libc6 libc-bin; do \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "$package")" ge 2.36-9+deb12u15 || exit 1; \
  done \
  && dpkg --compare-versions "$(dpkg-query -W -f='${Version}' bsdutils)" ge 1:2.38.1-5+deb12u4 \
  && for package in libblkid1 libmount1 libsmartcols1 libuuid1 mount util-linux util-linux-extra; do \
    dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "$package")" ge 2.38.1-5+deb12u4 || exit 1; \
  done \
  && rm -rf /var/lib/apt/lists/*
LABEL org.opencontainers.image.title="VergissMeinNicht" \
      org.opencontainers.image.description="Repeatable procedures with trustworthy execution history" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
# The release workflow passes the tag's version (18, D9): Workspace backups and MET Norway's User-Agent name it.
ARG VMN_VERSION=development
ENV NODE_ENV=production \
    VMN_VERSION=${VMN_VERSION} \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/vergissmeinnicht.sqlite
WORKDIR /app
COPY --from=server-deps /app /app
COPY apps/server/src apps/server/src
COPY packages packages
COPY --from=web /app/apps/web/dist apps/web/dist
COPY --from=tessdata /tessdata packages/media/tessdata
COPY LICENSE ./
COPY deploy/docker-entrypoint.sh /usr/local/bin/vergissmeinnicht
# npm/npx/corepack/yarn are not needed at runtime (the server runs with plain node): less attack
# surface, fewer scanner findings.
RUN cat packages/media/tessdata/NOTICE.txt >> third-party-notices-server.txt \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
  && chmod 0755 /usr/local/bin/vergissmeinnicht \
  && mkdir -p /data \
  && chown node:node /data \
  && chmod 0700 /data
USER node
VOLUME ["/data"]
EXPOSE 3000
# Ready = database reachable and all migrations applied (GET /api/health/ready).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health/ready').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["vergissmeinnicht"]
CMD ["serve"]
