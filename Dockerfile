# Build the static app, then serve it with nginx.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# "odoo" = online version backed by the Biinome ERP; empty = boards stay in the browser.
ARG VITE_BACKEND=odoo
ENV VITE_BACKEND=$VITE_BACKEND
RUN npm run build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
