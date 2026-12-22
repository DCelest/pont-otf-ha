# Image du pont OTF -> Home Assistant. Construite sur le PC (scripts/publier-nas.ps1), jamais sur le NAS.
# Image Node épinglée par version et par empreinte.
FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS dependances
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:26.15.0-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e
ENV TZ=Europe/Paris NODE_ENV=production
WORKDIR /app
COPY --from=dependances /app/node_modules ./node_modules
COPY package.json LICENSE NOTICE ./
COPY src ./src
# Faux plan inventé (essais) et modèles de config ; .dockerignore écarte les vrais fichiers.
COPY exemples ./exemples
COPY config ./config
COPY docs/ha ./docs/ha
RUN mkdir donnees && chown node:node donnees
USER node
CMD ["node", "src/index.ts", "--surveiller"]
