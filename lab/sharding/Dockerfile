FROM node:24-bookworm-slim
WORKDIR /lab
ENV DRIVER_VERSION=7.10.0
RUN npm install --ignore-scripts --no-audit --no-fund mongodb@${DRIVER_VERSION}
COPY cluster.mjs workload.mjs ./
ENTRYPOINT ["node", "cluster.mjs"]
