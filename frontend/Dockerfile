# TorqueTutor front end: build the React app, then serve it (and forward /api to the back end)
# with Caddy, which also gets HTTPS certificates automatically.
FROM node:20-alpine AS build
WORKDIR /app
# The site's public address, baked into the app at build time (e.g. https://torquetutor.org)
ARG REACT_APP_BACKEND_URL
ENV REACT_APP_BACKEND_URL=$REACT_APP_BACKEND_URL
COPY package.json yarn.lock* ./
RUN corepack enable && yarn install --network-timeout 600000
COPY . .
RUN yarn build

FROM caddy:2-alpine
COPY --from=build /app/build /srv
COPY Caddyfile /etc/caddy/Caddyfile
