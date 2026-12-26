FROM node:22-alpine AS frontend
WORKDIR /app/Frontend
COPY Frontend/package*.json ./
RUN npm ci
COPY Frontend/ ./
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY --chown=node:node Backend/ ./Backend/
COPY --from=frontend --chown=node:node /app/Frontend/dist ./Frontend/dist
USER node
EXPOSE 5000
CMD ["node", "Backend/server.js"]
