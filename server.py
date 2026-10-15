#!/usr/bin/env python3
"""
Playables Hub Server
Serves static files, manages game catalog,
and provides on-demand download API.
"""

import http.server
import socketserver
import os
import json
import urllib.parse
from download_game import download_game, update_catalog_entry

PORT = 8080
ROOT_DIR = "/Users/naer/code/Playables"

class PlayablesHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == '/api/catalog':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            
            catalog_file = os.path.join(ROOT_DIR, 'catalog.json')
            if os.path.exists(catalog_file):
                with open(catalog_file, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                # Verify actual folder existence on disk
                for item in data:
                    folder = item.get('folder', '')
                    idx_path = os.path.join(ROOT_DIR, folder, 'index.html')
                    item['downloaded'] = os.path.exists(idx_path)
                self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))
            else:
                self.wfile.write(b'[]')
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == '/api/download':
            query = urllib.parse.parse_qs(parsed.query)
            game_id = query.get('id', [None])[0]
            if not game_id:
                self.send_error(400, 'Missing game id')
                return

            catalog_file = os.path.join(ROOT_DIR, 'catalog.json')
            target_game = None
            if os.path.exists(catalog_file):
                with open(catalog_file, 'r', encoding='utf-8') as f:
                    catalog = json.load(f)
                for item in catalog:
                    if item.get('id') == game_id or item.get('folder', '').lower() == game_id.lower():
                        target_game = item
                        break

            if not target_game:
                self.send_error(404, 'Game not found in catalog')
                return

            print(f"[Server API] Starting download for: {target_game['title']}")
            success = download_game(target_game)
            if success:
                update_catalog_entry(target_game['id'], True)
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'status': 'ok', 'game': target_game}).encode('utf-8'))
            else:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'status': 'error', 'message': 'Download failed'}).encode('utf-8'))
            return

        super().do_POST()

def run():
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("", PORT), PlayablesHandler) as httpd:
        print(f"==================================================")
        print(f"🎮 YouTube Playables Hub Sunucusu Başlatıldı")
        print(f"📍 Adres: http://localhost:{PORT}")
        print(f"==================================================")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nSunucu durduruldu.")

if __name__ == "__main__":
    run()
