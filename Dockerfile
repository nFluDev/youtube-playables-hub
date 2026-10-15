FROM node:20-alpine

# Install Python3, pip, curl and build tools for sharp/native modules
RUN apk add --no-cache \
    python3 \
    py3-pip \
    curl \
    bash \
    build-base \
    vips-dev

WORKDIR /app

# Install python dependencies for crawler & sync engines
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip3 install --no-cache-dir requests beautifulsoup4

# Copy package manifests & install node dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy application files
COPY . .

# Ensure upload, data and persistent games directories exist
RUN mkdir -p uploads/avatars data games_storage

# Expose default application port
EXPOSE 8080

ENV NODE_ENV=production
ENV PORT=8080
ENV GAMES_DIR=/app/games_storage

CMD ["node", "server.js"]
