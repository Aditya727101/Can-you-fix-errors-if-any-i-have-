FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY tsconfig.json ./
COPY server.ts ./
COPY server ./server
COPY shared ./shared

ENV NODE_ENV=production
ENV STANDALONE_SERVER=true
ENV PORT=3000

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
