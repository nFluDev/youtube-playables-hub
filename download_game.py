#!/usr/bin/env python3
"""
Intelligent YouTube Playables Downloader.
Downloads a game by its Playable ID, pulls all assets,
and injects the ad-bypassing local playables_api_mock.js.
"""

import os
import re
import sys
import json
import urllib.request
import urllib.error
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

ROOT_DIR = "/Users/naer/code/Playables"
MOCK_SCRIPT_REF = '<script src="../playables_api_mock.js"></script>'

def get_game_asset_url(playable_id):
    """Fetch YouTube Playable page and extract the playables.usercontent.goog URL."""
    url = f"https://www.youtube.com/playables/{playable_id}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            content = resp.read().decode('utf-8', errors='ignore')
            m = re.search(r'https://([0-9]+\.playables\.usercontent\.goog[^\"\\><\s]+)', content)
            if m:
                # Remove #flags or fragments
                return m.group(0).split('#')[0]
    except Exception as e:
        print(f"Error fetching playable {playable_id}: {e}")
    return None

def download_file(url, dest_path):
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    if os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
        return True
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = resp.read()
            with open(dest_path, "wb") as f:
                f.write(data)
            return True
    except Exception:
        return False

def download_game(game_info):
    pid = game_info.get("id")
    title = game_info.get("title", pid)
    folder_name = game_info.get("folder") or re.sub(r'[^a-zA-Z0-9]', '', title) or pid
    dest_dir = os.path.join(ROOT_DIR, folder_name)
    os.makedirs(dest_dir, exist_ok=True)

    print(f"\n--- Downloading: {title} ({folder_name}) ---")
    asset_index_url = get_game_asset_url(pid)
    if not asset_index_url:
        print(f"Failed to find asset URL for {title}")
        return False

    base_url = asset_index_url.rsplit('/', 1)[0]
    print(f"Base URL: {base_url}")

    # 1. Download index.html
    try:
        req = urllib.request.Request(asset_index_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            html = resp.read().decode('utf-8', errors='ignore')
    except Exception as e:
        print(f"Failed to download index.html: {e}")
        return False

    # 2. Extract referenced scripts, stylesheets, icons
    found_urls = set()
    for tag_match in re.finditer(r'<(script|link|img)\s+[^>]*>', html, re.I):
        tag = tag_match.group(0)
        src_m = re.search(r'(?:src|href)=[\"\']([^\"\']+)[\"\']', tag, re.I)
        if src_m:
            ref = src_m.group(1)
            if "youtube.com/game_api" in ref or ref.startswith("data:"):
                continue
            found_urls.add(ref)

    # 3. Replace YouTube game_api with local mock in index.html
    html_mod = re.sub(
        r'<script[^>]*src=[\"\']https://www\.youtube\.com/game_api/[^\"\']+[\"\'][^>]*></script>',
        MOCK_SCRIPT_REF,
        html,
        flags=re.I
    )
    if MOCK_SCRIPT_REF not in html_mod:
        # Prepend to <head>
        html_mod = html_mod.replace('<head>', f'<head>\n  {MOCK_SCRIPT_REF}', 1)

    with open(os.path.join(dest_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(html_mod)

    # 4. Download first-level assets
    js_files_to_parse = []
    for ref in found_urls:
        clean_ref = ref.split('?')[0].split('#')[0]
        if clean_ref.startswith('http'):
            full_url = clean_ref
            rel_path = clean_ref.split('/')[-1]
        else:
            full_url = f"{base_url}/{clean_ref.lstrip('/')}"
            rel_path = clean_ref.lstrip('/')
        
        dest_path = os.path.join(dest_dir, rel_path)
        ok = download_file(full_url, dest_path)
        if ok and rel_path.endswith('.js'):
            js_files_to_parse.append((full_url, dest_path))

    # 5. Parse downloaded JS files for additional asset paths
    sub_assets = set()
    for js_url, js_path in js_files_to_parse:
        js_base = js_url.rsplit('/', 1)[0]
        try:
            with open(js_path, 'r', encoding='utf-8', errors='ignore') as f:
                js_content = f.read()
            for m in re.finditer(r'[\"\']([a-zA-Z0-9_\-./]+?\.(?:png|jpg|jpeg|webp|mp3|ogg|wav|json|atlas|skel|bin|ttf|woff|woff2))[\"\']', js_content):
                candidate = m.group(1).lstrip('./')
                if not candidate.startswith('http') and len(candidate) < 120 and ' ' not in candidate:
                    sub_assets.add(candidate)
        except Exception:
            pass

    print(f"Discovered {len(sub_assets)} sub-assets from JS files.")
    with ThreadPoolExecutor(max_workers=10) as executor:
        for sub in sub_assets:
            sub_url = f"{base_url}/{sub}"
            dest_path = os.path.join(dest_dir, sub)
            executor.submit(download_file, sub_url, dest_path)

    print(f"Successfully finished downloading: {title}")
    return True

def update_catalog_entry(pid, downloaded=True):
    catalog_path = os.path.join(ROOT_DIR, "catalog.json")
    if os.path.exists(catalog_path):
        with open(catalog_path, 'r', encoding='utf-8') as f:
            catalog = json.load(f)
        for item in catalog:
            if item.get('id') == pid:
                item['downloaded'] = downloaded
        with open(catalog_path, 'w', encoding='utf-8') as f:
            json.dump(catalog, f, indent=2, ensure_ascii=False)

def main():
    if len(sys.argv) > 1:
        target_id = sys.argv[1]
        catalog_path = os.path.join(ROOT_DIR, "catalog.json")
        with open(catalog_path, 'r', encoding='utf-8') as f:
            catalog = json.load(f)
        for item in catalog:
            if item['id'] == target_id or item['folder'].lower() == target_id.lower():
                ok = download_game(item)
                if ok:
                    update_catalog_entry(item['id'], True)
                return
        print(f"Game with id {target_id} not found in catalog.")
    else:
        print("Usage: python3 download_game.py <playable_id>")

if __name__ == "__main__":
    main()
