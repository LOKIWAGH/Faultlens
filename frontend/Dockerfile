FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

ENV VITE_GRAFANA_URL=/grafana/d/faultlens-incident/faultlens-incident-monitoring
ENV VITE_PROMETHEUS_URL=/grafana/
ENV VITE_LOKI_URL=/grafana/explore
ENV VITE_TEMPO_URL=/grafana/explore

RUN npm run build

FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]