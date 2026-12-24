FROM node:20-alpine

WORKDIR /app

# Copy only the minimal files needed for the webhook & payout server
COPY package.json ./
COPY api/_saspay.js api/_admin.js api/saspay-webhook.js ./api/
COPY payout-server/server.mjs ./payout-server/

ENV NODE_ENV=production
ENV PORT=8080

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1

CMD ["node", "payout-server/server.mjs"]
