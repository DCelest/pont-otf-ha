# Construite par Home Assistant sur sa machine, depuis le dossier préparé par « npm run application-ha ».
# Même image Node que le conteneur du NAS, épinglée par version et par empreinte.
FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json LICENSE NOTICE ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY src ./src
COPY exemples ./exemples
COPY config ./config
COPY docs/ha ./docs/ha
# Les données vont dans /data/pont, à part du formulaire de l'application (/data/options.json).
RUN ln -s /data/pont /app/donnees
CMD ["node", "src/page/application.ts"]
