FROM node:22-alpine

# Install Docker CLI to launch isolated ephemeral job containers (use gVisor `runsc` runtime on host)
RUN apk add --no-cache docker-cli

WORKDIR /app
COPY server.js ./server.js

ENV PORT=8200
ENV SANDBOX_RUNTIME=runc
EXPOSE 8200

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8200) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
