# syntax=docker/dockerfile:1
# The photo server. Build from the project root:  docker build -f docker/api.Dockerfile -t kaasijs-api .
# The Storage Box stays where it is: this image only needs ssh and your key (see docker-compose.yml).
FROM node:22-bookworm-slim
# ssh/sftp talk to the Storage Box; exiftool (perl) reads and writes the photo metadata
RUN apt-get update && apt-get install -y --no-install-recommends openssh-client perl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 DATA_DIR=/data HETZNER_SSH_KEY_PATH=/home/node/.ssh/box_key
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY docker/entrypoint.sh /entrypoint.sh
RUN mkdir -p /data /home/node/.ssh && chown -R node:node /data /home/node/.ssh && chmod 700 /home/node/.ssh && chmod +x /entrypoint.sh
USER node
VOLUME ["/data", "/home/node/.ssh"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:8787/api/me').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "server/index.mjs"]
