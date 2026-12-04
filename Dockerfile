# Playwrightin virallinen kuva sisältää Chromiumin ja sen järjestelmäkirjastot.
FROM mcr.microsoft.com/playwright:v1.63.0-noble

WORKDIR /app
# ffmpeg tekee videomainoksista MP4:n (H.264).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PORT=3000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY server.js ./
COPY lib ./lib
COPY public ./public

# Ilman DATABASE_URL-muuttujaa kampanjat tallennetaan tähän kansioon.
RUN mkdir -p /app/data && chown pwuser /app/data

USER pwuser
EXPOSE 3000
CMD ["node", "server.js"]
