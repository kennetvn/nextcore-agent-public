FROM node:24-bookworm-slim AS giao-dien
WORKDIR /giao-dien
COPY giao-dien/package.json giao-dien/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY giao-dien/ ./
RUN npm run build

FROM node:24-bookworm-slim
RUN groupadd -g 10001 crm && useradd -u 10001 -g crm -M -s /usr/sbin/nologin crm && install -d -o crm -g crm -m 0700 /data
WORKDIR /app
COPY package.json LICENSE NOTICE ./
COPY api/ api/
COPY may-chu/ may-chu/
COPY mau/ mau/
COPY --from=giao-dien /giao-dien/dist giao-dien/dist/
ENV NODE_ENV=production DU_LIEU=/data NODE_OPTIONS=--disable-warning=ExperimentalWarning
USER 10001:10001
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8080/khoe').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "may-chu/chay.mjs"]
