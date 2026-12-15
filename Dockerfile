FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js translator.js tts.js ./
COPY public ./public
COPY admin ./admin
# Dữ liệu (phòng, file, khóa) nằm ở /data: gắn ổ đĩa lưu trữ vào đây để không mất khi khởi động lại
ENV DATA_DIR=/data PORT=3000
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "server.js"]
