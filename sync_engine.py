#!/usr/bin/env python3
"""
Continuous Sync & Update Engine for YouTube Playables.
- Polls YouTube Playables via Innertube API
- Detects NEW games and downloads them into the ad-bypassing offline system
- Detects UPDATED games (remote CDN hash changes) and re-downloads fresh versions
"""

import os
import re
import sys
import json
import time
import urllib.request
from crawler import download_full_game, get_game_asset_url

ROOT_DIR = "/Users/naer/code/Playables"
GAMES_DIR = os.environ.get("GAMES_DIR") or ("/app/games_storage" if os.path.exists("/app/games_storage") else (os.path.join(ROOT_DIR, "games_storage") if os.path.exists(os.path.join(ROOT_DIR, "games_storage")) else ROOT_DIR))
API_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8"
BROWSE_URL = f"https://www.youtube.com/youtubei/v1/browse?key={API_KEY}"

def fetch_all_youtube_playables():
    """Scrapes YouTube Innertube API with visitorData pagination for 100% coverage."""
    all_cards = []

    def extract_cards(obj):
        cards = []
        def find(o):
            if isinstance(o, dict):
                if 'miniGameCardViewModel' in o: cards.append(o['miniGameCardViewModel'])
                for v in o.values(): find(v)
            elif isinstance(o, list):
                for x in o: find(x)
        find(obj)
        return cards

    def find_continuation_token(obj):
        token = None
        def find(o):
            nonlocal token
            if token: return
            if isinstance(o, dict):
                if 'continuationCommand' in o:
                    token = o['continuationCommand'].get('token')
                    return
                for v in o.values(): find(v)
            elif isinstance(o, list):
                for x in o: find(x)
        find(obj)
        return token

    payload = {
        'context': {'client': {'clientName': 'WEB', 'clientVersion': '2.20261014.01.00', 'hl': 'en', 'gl': 'US'}},
        'browseId': 'FEmini_app_destination'
    }
    req = urllib.request.Request(BROWSE_URL, data=json.dumps(payload).encode('utf-8'), headers={'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            res = json.loads(resp.read().decode('utf-8'))
    except Exception as e:
        print(f"[Sync] Initial browse error: {e}")
        return []

    visitor_data = res.get('responseContext', {}).get('visitorData')
    cards = extract_cards(res)
    all_cards.extend(cards)
    token = find_continuation_token(res)

    page = 2
    while token and page <= 30:
        payload_cont = {
            'context': {
                'client': {
                    'clientName': 'WEB',
                    'clientVersion': '2.20261014.01.00',
                    'hl': 'en',
                    'gl': 'US',
                    'visitorData': visitor_data
                }
            },
            'continuation': token
        }
        req_cont = urllib.request.Request(BROWSE_URL, data=json.dumps(payload_cont).encode('utf-8'), headers={'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0'})
        try:
            with urllib.request.urlopen(req_cont, timeout=15) as resp:
                res_cont = json.loads(resp.read().decode('utf-8'))
                page_cards = extract_cards(res_cont)
                if not page_cards: break
                all_cards.extend(page_cards)
                token = find_continuation_token(res_cont)
                page += 1
        except Exception as e:
            print(f"[Sync] Page {page} error: {e}")
            break

    print(f"[Sync] Fetched {len(all_cards)} raw game cards from YouTube Playables.")
    return all_cards

def run_sync_cycle():
    """Compares current catalog with YouTube, discovers new games & detects updates."""
    catalog_path = os.path.join(ROOT_DIR, "catalog.json")
    catalog_map = {}
    if os.path.exists(catalog_path):
        with open(catalog_path, 'r', encoding='utf-8') as fp:
            for g in json.load(fp):
                catalog_map[g['id']] = g

    raw_cards = fetch_all_youtube_playables()
    new_games_found = 0
    updated_games_found = 0

    for c in raw_cards:
        title = c.get('title', '')
        url = c.get('onTap', {}).get('innertubeCommand', {}).get('commandMetadata', {}).get('webCommandMetadata', {}).get('url', '')
        pid = url.split('/')[-1] if url else ''
        if not pid: continue

        sources = c.get('image', {}).get('sources', [])
        thumb = sources[-1].get('url', '') if sources else ''
        desc = c.get('accessibilityText', '')

        safe_folder = re.sub(r'[^a-zA-Z0-9]', '', title)
        if not safe_folder: safe_folder = pid

        if pid not in catalog_map:
            # NEW GAME DETECTED!
            print(f"[Sync] ★ NEW GAME DETECTED: {title} ({pid})")
            new_entry = {
                'id': pid,
                'title': title,
                'folder': safe_folder,
                'thumb': thumb,
                'desc': desc,
                'downloaded': False,
                'version_hash': None,
                'playUrl': f'{safe_folder}/index.html',
                'created_at': time.time(),
                'updated_at': time.time()
            }
            # Automatically download the new game with ad-bypass
            ok, vhash = download_full_game(new_entry)
            if ok:
                new_entry['downloaded'] = True
                new_entry['version_hash'] = vhash
            catalog_map[pid] = new_entry
            new_games_found += 1
        else:
            # CHECK FOR UPDATE ON EXISTING GAME
            existing = catalog_map[pid]
            is_downloaded = existing.get('downloaded') or os.path.exists(os.path.join(GAMES_DIR, existing.get('folder', ''), 'index.html')) or os.path.exists(os.path.join(ROOT_DIR, existing.get('folder', ''), 'index.html'))
            existing['downloaded'] = is_downloaded
            # If already downloaded, check if remote hash changed
            if is_downloaded:
                remote_url = get_game_asset_url(pid)
                if remote_url:
                    m_hash = re.search(r'https://([a-zA-Z0-9_-]+)\.(?:playables|h5games)\.usercontent\.goog', remote_url)
                    curr_hash = m_hash.group(1) if m_hash else None
                    if curr_hash and existing.get('version_hash') and curr_hash != existing.get('version_hash'):
                        print(f"[Sync] 🔄 UPDATE DETECTED for {title}: {existing.get('version_hash')} -> {curr_hash}")
                        ok, new_hash = download_full_game(existing)
                        if ok:
                            existing['version_hash'] = new_hash
                            existing['updated_at'] = time.time()
                            updated_games_found += 1

    # Save updated catalog
    with open(catalog_path, 'w', encoding='utf-8') as fp:
        json.dump(list(catalog_map.values()), fp, indent=2, ensure_ascii=False)

    print(f"\n[Sync] Cycle complete. New games: {new_games_found}, Updated games: {updated_games_found}, Total catalog: {len(catalog_map)}")
    return {
        'total': len(catalog_map),
        'new_games': new_games_found,
        'updated_games': updated_games_found
    }

if __name__ == "__main__":
    run_sync_cycle()
