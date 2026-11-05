#!/usr/bin/env python3
"""
Advanced Universal YouTube Playables Downloader & Asset Resolver.
Supports:
- Unity WebGL (TemplateData, Build/*.unityweb, Build/*.loader.js, wasm, symbols)
- Cocos Creator (Bundle configs, decoded UUID subdirs, textures, audio, fonts)
- Construct 3 (c3runtime, data.json, offline.json, media, images)
- Phaser / Pixi / Custom HTML5
- Injects local ad-bypassing playables_api_mock.js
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
GAMES_DIR = os.environ.get("GAMES_DIR") or ("/app/games_storage" if os.path.exists("/app/games_storage") else (os.path.join(ROOT_DIR, "games_storage") if os.path.exists(os.path.join(ROOT_DIR, "games_storage")) else ROOT_DIR))
MOCK_SCRIPT_REF = '<script src="../playables_api_mock.js"></script>'

BASE64_VALUES = [64] * 123
chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/='
for a, c in enumerate(chars): BASE64_VALUES[ord(c)] = a
HEX_CHARS = list('0123456789abcdef')
TEMPLATE_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 17, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]

def decode_uuid(t):
    if len(t) != 22: return t
    res = ['-'] * 36
    res[0] = t[0]; res[1] = t[1]
    r = 2
    for e in range(2, 22, 2):
        o = BASE64_VALUES[ord(t[e])]; c = BASE64_VALUES[ord(t[e + 1])]
        res[TEMPLATE_INDICES[r]] = HEX_CHARS[o >> 2]; r += 1
        res[TEMPLATE_INDICES[r]] = HEX_CHARS[((3 & o) << 2) | (c >> 4)]; r += 1
        res[TEMPLATE_INDICES[r]] = HEX_CHARS[15 & c]; r += 1
    return ''.join(res)

def get_game_asset_url(playable_id):
    url = f"https://www.youtube.com/playables/{playable_id}"
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        "Cookie": "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=PENDING+999; PREF=hl=en&gl=US",
        "Accept-Language": "en-US,en;q=0.9"
    }
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            content = resp.read().decode('utf-8', errors='ignore')
            m = re.search(r'https://([a-zA-Z0-9_-]+\.playables\.usercontent\.goog[^\s\"\\><]+)', content)
            if m:
                return m.group(0).split('#')[0]
            m_h5 = re.search(r'https://([a-zA-Z0-9_-]+\.h5games\.usercontent\.goog\/v\/[a-zA-Z0-9_-]+)', content)
            if m_h5:
                return m_h5.group(0).rstrip('/') + '/'
    except Exception as e:
        print(f"Error getting asset url for {playable_id}: {e}")
    return None

def download_file(url, dest_path, force=False):
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    if not force and os.path.exists(dest_path) and os.path.getsize(dest_path) > 0:
        return True
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = resp.read()
            with open(dest_path, "wb") as f:
                f.write(data)
            return True
    except Exception:
        return False

def resolve_unity_webgl(base_url, html, dest_dir):
    """Detect and download Unity WebGL assets."""
    unity_files = set()
    
    # 1. TemplateData images & styles
    m_td = re.findall(r'TemplateData/([a-zA-Z0-9_\-.]+\.(?:css|png|jpg|ico|json|svg))', html, re.I)
    for f in m_td:
        unity_files.add(f"TemplateData/{f}")

    # Common Unity template files
    common_td = [
        'TemplateData/style.css', 'TemplateData/progress-bar-full-dark.png',
        'TemplateData/progress-bar-empty-dark.png', 'TemplateData/unity-logo-dark.png',
        'TemplateData/webgl-logo.png', 'TemplateData/fullscreen-button.png', 'TemplateData/favicon.ico'
    ]
    for c in common_td:
        unity_files.add(c)

    # 2. Build files from config: dataUrl, frameworkUrl, codeUrl, loaderUrl
    for key in ['loaderUrl', 'dataUrl', 'frameworkUrl', 'codeUrl', 'symbolsUrl']:
        m_b = re.search(rf'{key}\s*:\s*[\"\']([^\"\']+)[\"\']', html)
        if m_b:
            unity_files.add(m_b.group(1))

    # Also extract buildUrl + filename
    m_bu = re.search(r'buildUrl\s*=\s*[\"\']([^\"\']+)[\"\']', html)
    if m_bu:
        bprefix = m_bu.group(1).rstrip('/')
        for m_name in re.finditer(r'(?:Build\.[a-zA-Z0-9_.]+\.unityweb|Build\.loader\.js)', html):
            unity_files.add(f"{bprefix}/{m_name.group(0)}")

    # Extract any direct Build/... references from html
    m_all_build = re.findall(r'Build/[a-zA-Z0-9_\-.]+\.(?:loader\.js|framework\.js\.unityweb|data\.unityweb|wasm\.unityweb|wasm|data|js)', html)
    for b in m_all_build:
        unity_files.add(b.lstrip('./').lstrip('/'))

    # Check style.css if downloaded
    td_style_url = f"{base_url}/TemplateData/style.css"
    td_style_path = os.path.join(dest_dir, "TemplateData/style.css")
    if download_file(td_style_url, td_style_path):
        try:
            with open(td_style_path, 'r', errors='ignore') as fp:
                css = fp.read()
            for m in re.finditer(r'url\([\'\"]?([a-zA-Z0-9_\-.]+\.(?:png|jpg|ico|svg))[\'\"]?\)', css):
                unity_files.add(f"TemplateData/{m.group(1)}")
        except Exception:
            pass

    # 3. Unity Addressables (StreamingAssets/aa/catalog.json and settings.json)
    catalog_rel_paths = [
        "StreamingAssets/aa/catalog.json",
        "StreamingAssets/aa/WebGL/catalog.json",
        "StreamingAssets/aa/settings.json"
    ]
    for cat_rel in catalog_rel_paths:
        cat_url = f"{base_url}/{cat_rel}"
        cat_dest = os.path.join(dest_dir, cat_rel)
        if download_file(cat_url, cat_dest):
            unity_files.add(cat_rel)
            try:
                with open(cat_dest, "r", errors="ignore") as fp:
                    cat_json = json.load(fp)
                internal_ids = cat_json.get("m_InternalIds", [])
                for item in internal_ids:
                    if isinstance(item, str) and item.endswith(".bundle"):
                        bundle_path = item.replace("{UnityEngine.AddressableAssets.Addressables.RuntimePath}", "StreamingAssets/aa")
                        bundle_path = bundle_path.lstrip("/")
                        unity_files.add(bundle_path)
            except Exception:
                pass

    return unity_files

def resolve_cocos_creator(base_url, html, dest_dir):
    """Detect Cocos Creator games and extract settings & bundles."""
    cocos_files = set()
    m_set = re.search(r'src/(settings\.[0-9a-fA-F]+\.js)', html)
    m_main = re.search(r'(main\.[0-9a-fA-F]+\.js)', html)
    m_engine = re.search(r'(cocos2d-js-min\.[0-9a-fA-F]+\.js)', html)

    if m_set: cocos_files.add(f"src/{m_set.group(1)}")
    if m_main: cocos_files.add(m_main.group(1))
    if m_engine: cocos_files.add(m_engine.group(1))

    # If settings is downloaded, parse bundles
    if m_set:
        set_url = f"{base_url}/src/{m_set.group(1)}"
        set_path = os.path.join(dest_dir, f"src/{m_set.group(1)}")
        if download_file(set_url, set_path):
            try:
                with open(set_path, 'r', errors='ignore') as fp:
                    set_js = fp.read()
                m_bv = re.search(r'bundleVers\s*:\s*({[^}]+})', set_js)
                if m_bv:
                    # Parse bundles and versions
                    bvers = json.loads(re.sub(r'([a-zA-Z0-9_]+):', r'"\1":', m_bv.group(1)))
                    for bname, bver in bvers.items():
                        cocos_files.add(f"assets/{bname}/config.{bver}.json")
                        cocos_files.add(f"assets/{bname}/index.{bver}.js")
            except Exception:
                pass

    return cocos_files

def resolve_construct3(base_url, html, dest_dir):
    """Detect Construct 3 games and offline.json."""
    c3_files = set()
    for m in re.finditer(r'[\"\']([a-zA-Z0-9_\-/]+?\.(?:js|json|png|jpg|webp|mp3|ogg|wav))[\"\']', html):
        ref = m.group(1)
        if any(x in ref.lower() for x in ['c3runtime', 'offline.json', 'data.json', 'scripts/', 'images/', 'media/']):
            c3_files.add(ref)

    # If offline.json exists, it lists all project files!
    off_url = f"{base_url}/offline.json"
    off_path = os.path.join(dest_dir, "offline.json")
    if download_file(off_url, off_path):
        try:
            with open(off_path, 'r', errors='ignore') as fp:
                off_data = json.load(fp)
            for f in off_data.get('fileList', []):
                c3_files.add(f.lstrip('/'))
        except Exception:
            pass

    return c3_files

def resolve_playgama(base_url, html, dest_dir):
    """Detect and download Playgama bridge, config, sound, and Unity build assets."""
    pg_files = set()
    is_playgama = 'playgama' in html.lower() or 'playgama-bridge' in html.lower()

    # Always check if bridge files exist or are referenced
    m_scripts = re.findall(r'src=[\"\']([^\"\']*playgama[^\"\']*)[\"\']', html, re.I)
    for s in m_scripts:
        clean_s = s.lstrip('./').lstrip('/')
        pg_files.add(clean_s)

    common_pg = [
        'playgama-bridge-unity.js',
        'playgama-bridge.js',
        'playgama-bridge-config.json',
        'playgama.mp3'
    ]
    if is_playgama:
        for c in common_pg:
            pg_files.add(c)

    # 1. Download and parse playgama-bridge-config.json if possible
    cfg_url = f"{base_url}/playgama-bridge-config.json"
    cfg_path = os.path.join(dest_dir, "playgama-bridge-config.json")
    if download_file(cfg_url, cfg_path, force=True):
        pg_files.add("playgama-bridge-config.json")
        try:
            with open(cfg_path, 'r', errors='ignore') as fp:
                cfg_data = json.load(fp)
            platforms = cfg_data.get('platforms', {})
            for p_key, p_val in platforms.items():
                if isinstance(p_val, dict) and 'loadingSound' in p_val:
                    snd_url = p_val['loadingSound'].get('url')
                    if snd_url:
                        pg_files.add(snd_url.lstrip('./').lstrip('/'))
        except Exception:
            pass

    # 2. Download and parse playgama-bridge-unity.js to extract Unity Build loader & assets
    unity_js_url = f"{base_url}/playgama-bridge-unity.js"
    unity_js_path = os.path.join(dest_dir, "playgama-bridge-unity.js")
    if download_file(unity_js_url, unity_js_path, force=True):
        pg_files.add("playgama-bridge-unity.js")
        try:
            with open(unity_js_path, 'r', errors='ignore') as fp:
                js_content = fp.read()
            matches = re.findall(r'Build/[a-zA-Z0-9_\-.]+\.(?:loader\.js|framework\.js\.unityweb|data\.unityweb|wasm\.unityweb|wasm|data|js)', js_content)
            for m in matches:
                pg_files.add(m.lstrip('./').lstrip('/'))
            for key in ['loaderUrl', 'dataUrl', 'frameworkUrl', 'codeUrl']:
                for m in re.finditer(rf'{key}\s*:\s*[\"\']([^\"\']+)[\"\']', js_content):
                    pg_files.add(m.group(1).lstrip('./').lstrip('/'))
        except Exception:
            pass

    return pg_files

def download_full_game(game_info):
    pid = game_info.get("id")
    title = game_info.get("title", pid)
    folder_name = game_info.get("folder") or re.sub(r'[^a-zA-Z0-9]', '', title) or pid
    dest_dir = os.path.join(GAMES_DIR, folder_name)
    os.makedirs(dest_dir, exist_ok=True)

    print(f"\n[Crawler] Processing: {title} ({folder_name})")
    asset_index_url = get_game_asset_url(pid)
    if not asset_index_url:
        print(f"[Crawler] Error: Could not resolve remote asset URL for {title}")
        return False, None

    # Track remote asset hash
    m_hash = re.search(r'https://([0-9]+)\.playables\.usercontent\.goog', asset_index_url)
    remote_hash = m_hash.group(1) if m_hash else None
    base_url = asset_index_url.rsplit('/', 1)[0]

    # Download index.html
    try:
        req = urllib.request.Request(asset_index_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            html = resp.read().decode('utf-8', errors='ignore')
    except Exception as e:
        print(f"[Crawler] Error downloading index.html: {e}")
        return False, None

    # Replace YouTube game_api/v1 with universal mock
    html_mod = re.sub(
        r'<script[^>]*src=[\"\']https://www\.youtube\.com/game_api/[^\"\']+[\"\'][^>]*>.*?</script>',
        MOCK_SCRIPT_REF,
        html,
        flags=re.I
    )
    if MOCK_SCRIPT_REF not in html_mod:
        html_mod = html_mod.replace('<head>', f'<head>\n  {MOCK_SCRIPT_REF}', 1)

    with open(os.path.join(dest_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(html_mod)

    # Collect assets from all engine resolvers
    all_assets = set()
    all_assets.update(resolve_unity_webgl(base_url, html, dest_dir))
    all_assets.update(resolve_playgama(base_url, html, dest_dir))
    all_assets.update(resolve_cocos_creator(base_url, html, dest_dir))
    all_assets.update(resolve_construct3(base_url, html, dest_dir))

    # General tags
    for tag_m in re.finditer(r'<(script|link|img|audio|video)\s+[^>]*>', html, re.I):
        src_m = re.search(r'(?:src|href)=[\"\']([^\"\']+)[\"\']', tag_m.group(0), re.I)
        if src_m:
            ref = src_m.group(1)
            if "youtube.com/game_api" not in ref and not ref.startswith("data:"):
                all_assets.add(ref.split('?')[0].split('#')[0].lstrip('/'))

    # Download collected files in parallel
    js_files_to_scan = []
    with ThreadPoolExecutor(max_workers=16) as executor:
        futures = {}
        for rel_path in all_assets:
            if not rel_path or rel_path.startswith('http'): continue
            file_url = f"{base_url}/{rel_path}"
            dest_path = os.path.join(dest_dir, rel_path)
            futures[executor.submit(download_file, file_url, dest_path)] = (rel_path, dest_path)

        for fut in futures:
            rel, dpath = futures[fut]
            try:
                ok = fut.result()
                if ok and rel.endswith('.js'):
                    js_files_to_scan.append(dpath)
            except Exception:
                pass

    # Deep scan downloaded JS files for secondary assets
    secondary_assets = set()
    for js_p in js_files_to_scan:
        try:
            with open(js_p, 'r', errors='ignore') as fp:
                code = fp.read()
            for m in re.finditer(r'[\"\']([a-zA-Z0-9_\-/]+?\.(?:png|jpg|jpeg|webp|mp3|ogg|wav|json|atlas|skel|bin|ttf|unityweb))[\"\']', code):
                cand = m.group(1).lstrip('./')
                if len(cand) < 120 and ' ' not in cand and not cand.startswith('http'):
                    secondary_assets.add(cand)
        except Exception:
            pass

    if secondary_assets:
        with ThreadPoolExecutor(max_workers=16) as executor:
            for cand in secondary_assets:
                f_url = f"{base_url}/{cand}"
                d_p = os.path.join(dest_dir, cand)
                executor.submit(download_file, f_url, d_p)

    print(f"[Crawler] Successfully resolved and downloaded {title} (version: {remote_hash})")
    return True, remote_hash

if __name__ == "__main__":
    if len(sys.argv) > 1:
        pid = sys.argv[1]
        with open(os.path.join(ROOT_DIR, "catalog.json")) as f:
            cat = json.load(f)
        for g in cat:
            if g['id'] == pid or g['folder'].lower() == pid.lower():
                download_full_game(g)
                break
