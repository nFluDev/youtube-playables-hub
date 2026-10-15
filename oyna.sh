#!/bin/bash
# YouTube Playables Hub Başlatıcı

PORT=${PORT:-8080}
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=================================================="
echo "🎮 YouTube Playables Hub Başlatılıyor..."
echo "📍 Adres: http://localhost:$PORT"
echo "=================================================="

# Tarayıcıyı aç
if which open > /dev/null; then
    (sleep 1 && open "http://localhost:$PORT") &
elif which xdg-open > /dev/null; then
    (sleep 1 && xdg-open "http://localhost:$PORT") &
fi

cd "$DIR"

if command -v node > /dev/null 2>&1; then
    exec node server.js
else
    exec python3 server.py
fi
