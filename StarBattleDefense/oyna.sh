#!/bin/bash
# Star Battle Defense - Yerel Başlatıcı

PORT=8080
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "Star Battle Defense başlatılıyor..."
echo "Adres: http://localhost:$PORT"

# Tarayıcıda aç
if which open > /dev/null; then
    (sleep 1 && open "http://localhost:$PORT") &
elif which xdg-open > /dev/null; then
    (sleep 1 && xdg-open "http://localhost:$PORT") &
fi

cd "$DIR" && python3 -m http.server $PORT
