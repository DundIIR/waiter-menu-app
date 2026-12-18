FROM waiter-dev-local:5.4.2-node24.24.0-r2@sha256:56c327319d3f863d45fc27324db047c4d085e3f9192f7160de2bdcc845b406cd AS generated

FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /probe
# Only the already-verified Linux Prisma modules and system TLS files, never the Waiter app itself.
COPY --from=generated /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=generated /app/node_modules/.prisma/client ./node_modules/.prisma/client
COPY --from=generated /usr/lib/x86_64-linux-gnu/libssl.so.3 /usr/lib/x86_64-linux-gnu/libcrypto.so.3 /usr/lib/x86_64-linux-gnu/
COPY --from=generated /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
RUN node -e "const fs=require('node:fs');const crypto=require('node:crypto');if(require('@prisma/client').Prisma.prismaVersion.client!=='6.15.0'||crypto.createHash('sha256').update(fs.readFileSync('node_modules/.prisma/client/schema.prisma')).digest('hex')!=='66bbc4e3dbc16a9dcc4a7ac0f0acc66285591b0b2ddfdcf18ee20cb0843eb675')process.exit(1); require('./node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node');"
COPY server.mjs ./
ENV NODE_ENV=production PORT=8080 SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
