FROM node:22-bookworm-slim

WORKDIR /opt/odl

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

CMD ["node", "src/init.js"]
