FROM node:22-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --chown=node:node src/ src/
COPY --chown=node:node api/ api/
COPY --chown=node:node server/ server/
COPY --chown=node:node scripts.mjs ./
RUN mkdir -p /data && chown node:node /data
USER node
ENV NODE_ENV=production
ENV PORT=3000
ENV FOCUSOS_SQLITE_PATH=/data/focusos.sqlite
EXPOSE 3000
CMD ["node", "scripts.mjs", "serve", "--port", "3000"]
