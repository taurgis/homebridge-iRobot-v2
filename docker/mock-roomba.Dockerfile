FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm install --no-save --no-package-lock aedes@^2.1.0
COPY tools/mock-roomba ./tools/mock-roomba
EXPOSE 443 8883 5678/udp
CMD ["node", "tools/mock-roomba/server.mjs"]
