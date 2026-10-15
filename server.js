/**
 * Production-Grade Full-Stack Server for YouTube Playables Hub.
 * 
 * Features:
 * - User Authentication (Register, Login, JWT, HttpOnly Cookies)
 * - Password Reset via SMTP & Password Change
 * - Optimized Avatar Upload (128x128 WebP via Sharp)
 * - Personalized Recommendation Algorithm based on Playtime
 * - Full Catalog (1,500+ Games) & On-Demand Downloader
 * - Auto-Detection & Auto-Update Engine integration
 * - PostgreSQL + Redis with local fallbacks
 */

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const https = require('https');
const compression = require('compression');
const { spawn } = require('child_process');

// Load .env file if present
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  if (typeof process.loadEnvFile === 'function') {
    try { process.loadEnvFile(envPath); } catch(e) {}
  } else {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      content.split(/\r?\n/).forEach(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const k = trimmed.slice(0, eqIdx).trim();
          let v = trimmed.slice(eqIdx + 1).trim();
          if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
            v = v.slice(1, -1);
          }
          if (process.env[k] === undefined) process.env[k] = v;
        }
      });
    } catch(e) {}
  }
}

const { initDB, DB } = require('./db');
const { initRedis, Cache } = require('./redisClient');
const { sendPasswordResetEmail } = require('./mailer');
const { generateRecommendations, analyzeUserGamerStyle } = require('./recommendationEngine');

const app = express();
const PORT = parseInt(process.env.PORT || '8001');
const JWT_SECRET = process.env.JWT_SECRET || 'gamehost_super_secure_jwt_secret_2026';
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://gamehost.dev';

// Directories & Logging
const ROOT_DIR = __dirname;
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads', 'avatars');
const DATA_DIR = path.join(ROOT_DIR, 'data');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const LOG_FILE = path.join(DATA_DIR, 'gamehost.log');
function logMessage(level, msg) {
  const ts = new Date().toISOString();
  const line = `[${ts}] [${level}] ${msg}\n`;
  try { fs.appendFileSync(LOG_FILE, line); } catch(e) {}
}

// 1. Performance Compression (Gzip & Deflate)
app.use(compression());

// 2. Ultra-Detailed Request Logger
app.use((req, res, next) => {
  const start = Date.now();
  const ip = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress;

  res.on('finish', () => {
    const duration = Date.now() - start;
    const status = res.statusCode;
    const msg = `${req.method} ${req.originalUrl || req.url} -> HTTP ${status} (${duration}ms) [IP: ${ip}]`;
    if (status >= 500) {
      console.error(`\x1b[31m[ERROR]\x1b[0m ${msg}`);
      logMessage('ERROR', msg);
    } else if (status >= 400) {
      console.warn(`\x1b[33m[WARN]\x1b[0m ${msg}`);
      logMessage('WARN', msg);
    } else {
      console.log(`\x1b[32m[INFO]\x1b[0m ${msg}`);
      logMessage('INFO', msg);
    }
  });
  next();
});

// Middlewares
app.use(cors({ origin: true, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 3. Unity WebGL MIME Types & Asset Optimization
app.use((req, res, next) => {
  const p = req.path.toLowerCase();
  if (p.endsWith('.wasm.unityweb') || p.endsWith('.wasm')) {
    res.setHeader('Content-Type', 'application/wasm');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  } else if (p.endsWith('.data.unityweb') || p.endsWith('.bundle')) {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  } else if (p.endsWith('.framework.js.unityweb') || p.endsWith('.loader.js')) {
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  } else if (p.endsWith('.png') || p.endsWith('.webp') || p.endsWith('.jpg') || p.endsWith('.jpeg')) {
    res.setHeader('Cache-Control', 'public, max-age=604800');
  }
  next();
});

// 4. Transparent On-Demand CDN Proxy for Game Assets
app.use('/SlimeWarriorAgeofWar/StreamingAssets', (req, res, next) => {
  const relPath = req.path.replace(/^\//, '');
  if (!relPath) return next();
  const localFile = path.join(ROOT_DIR, 'SlimeWarriorAgeofWar', 'StreamingAssets', relPath);
  if (fs.existsSync(localFile) && fs.statSync(localFile).size > 0) {
    return next(); // Static middleware serves it from disk
  }

  const cdnUrl = `https://8188165725076780743.playables.usercontent.goog/v/assets/StreamingAssets/${relPath}`;
  console.log(`\x1b[36m[GameHost CDN Proxy]\x1b[0m Fetching on-demand asset: ${relPath}`);

  https.get(cdnUrl, (remoteRes) => {
    if (remoteRes.statusCode === 200) {
      fs.mkdirSync(path.dirname(localFile), { recursive: true });
      const fileStream = fs.createWriteStream(localFile);
      remoteRes.pipe(fileStream);
      res.setHeader('Content-Type', remoteRes.headers['content-type'] || 'application/octet-stream');
      remoteRes.pipe(res);
    } else {
      next();
    }
  }).on('error', (err) => {
    console.error(`[GameHost CDN Proxy] Error fetching ${relPath}:`, err.message);
    next();
  });
});

// Static file routes
app.use('/uploads/avatars', express.static(UPLOADS_DIR, { maxAge: '7d' }));
app.use(express.static(ROOT_DIR, {
  extensions: ['html', 'htm'],
  setHeaders: (res, path) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
}));

// Multer memory storage for avatar uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Sadece görsel dosyaları yüklenebilir!'), false);
  }
});

// Auth Middleware
function authMiddleware(req, res, next) {
  let token = req.cookies.token;
  if (!token && req.headers.authorization) {
    const parts = req.headers.authorization.split(' ');
    if (parts.length === 2 && parts[0] === 'Bearer') token = parts[1];
  }

  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
  } catch(e) {
    req.user = null;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Bu işlem için giriş yapmalısınız.' });
  }
  next();
}

app.use(authMiddleware);

// Cloudflare Turnstile Verification Helper
async function verifyTurnstile(token, ip) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const enforce = process.env.TURNSTILE_ENFORCE === 'true' || process.env.TURNSTILE_ENFORCE === '1';

  // If secret is dummy placeholder 'x' or empty, ALWAYS pass in test/dev mode
  if (!secret || secret === 'x') {
    return { success: true };
  }

  // If Turnstile is not enforced, pass
  if (!enforce) {
    return { success: true };
  }

  if (!token) {
    return { success: false, error: 'Lütfen Turnstile bot doğrulamasını tamamlayın.' };
  }

  try {
    const postData = new URLSearchParams({
      secret: secret,
      response: token,
      remoteip: ip || ''
    }).toString();

    const verifyResult = await new Promise((resolve) => {
      const request = https.request('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(postData)
        },
        timeout: 6000
      }, (response) => {
        let body = '';
        response.on('data', chunk => body += chunk);
        response.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch(e) {
            resolve({ success: false, error: 'Invalid JSON from Turnstile' });
          }
        });
      });

      request.on('error', (err) => {
        console.error('[Turnstile] Request error:', err);
        resolve({ success: false, error: err.message });
      });

      request.on('timeout', () => {
        request.destroy();
        resolve({ success: false, error: 'Turnstile verification timed out' });
      });

      request.write(postData);
      request.end();
    });

    if (!verifyResult.success) {
      console.warn('[Turnstile] Cloudflare rejected token:', verifyResult['error-codes']);
      return { success: false, error: 'Güvenlik doğrulaması başarısız oldu (Turnstile). Lütfen tekrar deneyin.' };
    }

    return { success: true };
  } catch(err) {
    console.error('[Turnstile] Verification exception:', err);
    return { success: false, error: 'Doğrulama servisine bağlanılamadı.' };
  }
}

// Config endpoint for client-side keys
app.get('/api/config', (req, res) => {
  res.json({
    turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SITE_KEY !== 'x') ? process.env.TURNSTILE_SITE_KEY : '',
    turnstileEnforce: process.env.TURNSTILE_ENFORCE === 'true' || process.env.TURNSTILE_ENFORCE === '1',
    googleClientId: process.env.GOOGLE_CLIENT_ID || ''
  });
});

// ============================================================
// AUTHENTICATION ROUTES
// ============================================================

// Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, username, password, turnstileToken } = req.body;
    const tokenToVerify = turnstileToken || req.body['cf-turnstile-response'];
    const clientIp = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress;

    const turnstileCheck = await verifyTurnstile(tokenToVerify, clientIp);
    if (!turnstileCheck.success) {
      return res.status(400).json({ error: turnstileCheck.error });
    }

    if (!email || !username || !password) {
      return res.status(400).json({ error: 'E-posta, kullanıcı adı ve şifre zorunludur.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Şifre en az 6 karakter olmalıdır.' });
    }

    const existingEmail = await DB.findUserByEmail(email);
    if (existingEmail) {
      return res.status(400).json({ error: 'Bu e-posta adresi zaten kullanımda.' });
    }
    const existingUser = await DB.findUserByUsername(username);
    if (existingUser) {
      return res.status(400).json({ error: 'Bu kullanıcı adı zaten alınmış.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(password, salt);
    const user = await DB.createUser(email.toLowerCase().trim(), username.trim(), hash);

    const token = jwt.sign({ id: user.id, email: user.email, username: user.username }, JWT_SECRET, { expiresIn: '30d' });

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });

    res.json({ status: 'ok', user, token });
  } catch(err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Kayıt sırasında bir hata oluştu.' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { login, password, turnstileToken } = req.body; // login can be email or username
    const tokenToVerify = turnstileToken || req.body['cf-turnstile-response'];
    const clientIp = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress;

    const turnstileCheck = await verifyTurnstile(tokenToVerify, clientIp);
    if (!turnstileCheck.success) {
      return res.status(400).json({ error: turnstileCheck.error });
    }

    if (!login || !password) {
      return res.status(400).json({ error: 'Kullanıcı adı/e-posta ve şifre gereklidir.' });
    }

    let user = await DB.findUserByEmail(login);
    if (!user) user = await DB.findUserByUsername(login);

    if (!user) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı adı veya şifre.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Geçersiz kullanıcı adı veya şifre.' });
    }

    const token = jwt.sign({ id: user.id, email: user.email, username: user.username }, JWT_SECRET, { expiresIn: '30d' });

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });

    const safeUser = { id: user.id, email: user.email, username: user.username, avatar_url: user.avatar_url };
    res.json({ status: 'ok', user: safeUser, token });
  } catch(err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Giriş sırasında bir hata oluştu.' });
  }
});

// Google OAuth Sign-In
app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).json({ error: 'Google kimlik bilgisi (credential) eksik.' });
    }

    // Verify token with Google TokenInfo API
    const googleVerifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
    const googleData = await new Promise((resolve, reject) => {
      https.get(googleVerifyUrl, (gRes) => {
        let body = '';
        gRes.on('data', chunk => body += chunk);
        gRes.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch(e) {
            reject(new Error('Google yanıtı çözümlenemedi.'));
          }
        });
      }).on('error', reject);
    });

    if (googleData.error_description || !googleData.email) {
      console.warn('[Google Auth] Token verification failed:', googleData.error_description);
      return res.status(400).json({ error: 'Geçersiz Google oturum belirteci: ' + (googleData.error_description || '') });
    }

    const email = googleData.email.toLowerCase().trim();
    let user = await DB.findUserByEmail(email);

    if (!user) {
      // Create user from Google profile
      let baseUsername = (googleData.name || googleData.given_name || email.split('@')[0])
        .replace(/[^a-zA-Z0-9_]/g, '')
        .slice(0, 20);
      if (!baseUsername) baseUsername = 'player';

      let candidateUsername = baseUsername;
      let counter = 1;
      while (await DB.findUserByUsername(candidateUsername)) {
        candidateUsername = `${baseUsername}${counter++}`;
      }

      const randomPassword = crypto.randomBytes(16).toString('hex');
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(randomPassword, salt);
      user = await DB.createUser(email, candidateUsername, hash);

      if (googleData.picture) {
        await DB.updateUserAvatar(user.id, googleData.picture);
        user.avatar_url = googleData.picture;
      }
    }

    const token = jwt.sign({ id: user.id, email: user.email, username: user.username }, JWT_SECRET, { expiresIn: '30d' });

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 24 * 60 * 60 * 1000,
      sameSite: 'lax'
    });

    const safeUser = { id: user.id, email: user.email, username: user.username, avatar_url: user.avatar_url };
    console.log(`\x1b[32m[Google Auth]\x1b[0m Successful sign-in for: ${safeUser.email} (${safeUser.username})`);
    res.json({ status: 'ok', user: safeUser, token });
  } catch(err) {
    console.error('[Google Auth] Error:', err);
    res.status(500).json({ error: 'Google ile giriş sırasında hata oluştu: ' + err.message });
  }
});

// Get current user profile & stats
app.get('/api/auth/me', async (req, res) => {
  if (!req.user) {
    return res.json({ authenticated: false, user: null });
  }
  try {
    const user = await DB.findUserById(req.user.id);
    if (!user) return res.json({ authenticated: false, user: null });
    const favorites = await DB.getUserFavorites(user.id);
    const playStats = await DB.getUserPlayStats(user.id);

    // Load catalog to calculate user game style
    const catalog = getCatalogData();
    const style = analyzeUserGamerStyle(playStats, catalog);

    res.json({
      authenticated: true,
      user: {
        ...user,
        favorites,
        playStats,
        gamerStyle: style
      }
    });
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// Logout
app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ status: 'ok' });
});

// Forgot Password
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: 'E-posta adresi gereklidir.' });

    const user = await DB.findUserByEmail(email);
    if (!user) {
      // Don't disclose user non-existence for security
      return res.json({ status: 'ok', message: 'Eğer bu e-posta adresi sistemimizde kayıtlı ise şifre sıfırlama bağlantısı gönderilmiştir.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await DB.createPasswordReset(user.id, token, expiresAt);
    const result = await sendPasswordResetEmail(user.email, token, user.username);

    res.json({
      status: 'ok',
      message: 'Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.',
      devUrl: result.devUrl // present in development mode
    });
  } catch(err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Şifre sıfırlama e-postası gönderilemedi.' });
  }
});

// Reset Password with Token
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({ error: 'Token ve yeni şifre gereklidir.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Yeni şifre en az 6 karakter olmalıdır.' });
    }

    const record = await DB.verifyPasswordResetToken(token);
    if (!record) {
      return res.status(400).json({ error: 'Geçersiz veya süresi dolmuş sıfırlama bağlantısı.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(newPassword, salt);

    await DB.updateUserPassword(record.user_id, hash);
    await DB.markPasswordResetUsed(token);

    res.json({ status: 'ok', message: 'Şifreniz başarıyla güncellendi. Artık yeni şifrenizle giriş yapabilirsiniz.' });
  } catch(err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Şifre sıfırlanırken hata oluştu.' });
  }
});

// Change Password (for logged in user)
app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Mevcut şifre ve yeni şifre gereklidir.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Yeni şifre en az 6 karakter olmalıdır.' });
    }

    const user = await DB.findUserByEmail(req.user.email);
    const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Mevcut şifreniz hatalı.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(newPassword, salt);
    await DB.updateUserPassword(user.id, hash);

    res.json({ status: 'ok', message: 'Şifreniz başarıyla değiştirildi.' });
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// Profile Avatar Upload & Sharp Optimization
app.post('/api/user/avatar', requireAuth, upload.single('avatar'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Lütfen bir görsel dosyası seçin.' });
    }

    const filename = `user_${req.user.id}_${Date.now()}.webp`;
    const destPath = path.join(UPLOADS_DIR, filename);

    // Optimize image with Sharp:
    // 1. Auto-rotate based on EXIF
    // 2. Resize to 128x128 with smart center cover crop
    // 3. Compress to high quality WebP
    await sharp(req.file.buffer)
      .rotate()
      .resize(128, 128, { fit: 'cover', position: 'center' })
      .webp({ quality: 85, effort: 4 })
      .toFile(destPath);

    const avatarUrl = `/uploads/avatars/${filename}`;
    await DB.updateUserAvatar(req.user.id, avatarUrl);

    res.json({ status: 'ok', avatarUrl });
  } catch(err) {
    console.error('Avatar upload error:', err);
    res.status(500).json({ error: 'Profil fotoğrafı işlenirken hata oluştu: ' + err.message });
  }
});

// ============================================================
// PLAYTIME TRACKING & RECOMMENDATION ENGINE
// ============================================================

// Heartbeat to record playtime & gaming style
app.post('/api/play/heartbeat', async (req, res) => {
  try {
    const { gameId, seconds = 15 } = req.body;
    if (!gameId) return res.status(400).json({ error: 'gameId required' });

    if (req.user) {
      await DB.recordPlaytime(req.user.id, gameId, parseInt(seconds));
    }
    res.json({ status: 'ok' });
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// Personalized Recommendations
app.get('/api/recommendations', async (req, res) => {
  try {
    const catalog = getCatalogData();
    let playStats = [];
    let favSet = new Set();

    if (req.user) {
      playStats = await DB.getUserPlayStats(req.user.id);
      const favs = await DB.getUserFavorites(req.user.id);
      favSet = new Set(favs);
    }

    const result = generateRecommendations(catalog, playStats, favSet, 12);
    res.json(result);
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// Favorites Toggle
app.post('/api/favorites/toggle', requireAuth, async (req, res) => {
  try {
    const { gameId } = req.body;
    if (!gameId) return res.status(400).json({ error: 'gameId required' });

    const currentFavs = await DB.getUserFavorites(req.user.id);
    let isFav = currentFavs.includes(gameId);

    if (isFav) {
      await DB.removeFavorite(req.user.id, gameId);
      isFav = false;
    } else {
      await DB.addFavorite(req.user.id, gameId);
      isFav = true;
    }

    res.json({ status: 'ok', isFavorite: isFav });
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// Sync offline guest data to logged-in user
app.post('/api/user/sync', requireAuth, async (req, res) => {
  try {
    const { favorites = [], playStats = [] } = req.body;
    for (const gid of favorites) {
      await DB.addFavorite(req.user.id, gid);
    }
    for (const s of playStats) {
      if (s.gameId && s.seconds) {
        await DB.recordPlaytime(req.user.id, s.gameId, parseInt(s.seconds));
      }
    }
    res.json({ status: 'ok' });
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// CATALOG, THUMBNAIL PROXY, DOWNLOADS & AUTO-SYNC
// ============================================================

function getCatalogData() {
  const catalogPath = path.join(ROOT_DIR, 'catalog.json');
  if (fs.existsSync(catalogPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(catalogPath, 'utf-8'));
      for (const item of data) {
        const folder = item.folder || '';
        item.downloaded = fs.existsSync(path.join(ROOT_DIR, folder, 'index.html'));
      }
      return data;
    } catch(e) {}
  }
  return [];
}

app.get('/api/catalog', async (req, res) => {
  try {
    const cached = await Cache.get('catalog:all');
    if (cached) {
      return res.json(JSON.parse(cached));
    }
    const data = getCatalogData();
    await Cache.set('catalog:all', JSON.stringify(data), 60); // cache for 1 min
    res.json(data);
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// On-demand game downloader
app.post('/api/download', (req, res) => {
  const gameId = req.query.id || req.body.id;
  if (!gameId) return res.status(400).json({ error: 'Missing game id' });

  const catalog = getCatalogData();
  const target = catalog.find(x => x.id === gameId || (x.folder && x.folder.toLowerCase() === gameId.toLowerCase()));
  if (!target) return res.status(404).json({ error: 'Game not found in catalog' });

  console.log(`[API Download] Triggering universal crawler for: ${target.title}`);
  const py = spawn('python3', [path.join(ROOT_DIR, 'crawler.py'), target.id]);

  let stderr = '';
  py.stderr.on('data', d => { stderr += d.toString(); });

  py.on('close', code => {
    if (code === 0) {
      // Invalidate cache
      Cache.del('catalog:all');
      res.json({ status: 'ok', game: target });
    } else {
      res.status(500).json({ error: 'Download failed', details: stderr });
    }
  });
});

// Auto-Sync trigger endpoint
app.post('/api/sync', (req, res) => {
  console.log('[API Sync] Starting continuous sync engine cycle...');
  const py = spawn('python3', [path.join(ROOT_DIR, 'sync_engine.py')]);

  let stdout = '';
  py.stdout.on('data', d => { stdout += d.toString(); });

  py.on('close', code => {
    Cache.del('catalog:all');
    res.json({ status: code === 0 ? 'ok' : 'error', output: stdout });
  });
});

// Thumbnail proxy to fix broken images / 403 / CORS
const thumbCache = new Map();
app.get('/api/thumb', async (req, res) => {
  const thumbUrl = req.query.url;
  if (!thumbUrl || !thumbUrl.startsWith('http')) {
    return res.redirect('/favicon.ico');
  }

  if (thumbCache.has(thumbUrl)) {
    const cached = thumbCache.get(thumbUrl);
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(cached.buffer);
  }

  const https = thumbUrl.startsWith('https') ? require('https') : require('http');
  https.get(thumbUrl, { headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': '' } }, (remoteRes) => {
    if (remoteRes.statusCode === 200) {
      const chunks = [];
      remoteRes.on('data', chunk => chunks.push(chunk));
      remoteRes.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const contentType = remoteRes.headers['content-type'] || 'image/jpeg';
        thumbCache.set(thumbUrl, { buffer, contentType });
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.send(buffer);
      });
    } else {
      res.redirect(thumbUrl);
    }
  }).on('error', () => {
    res.redirect('/favicon.ico');
  });
});

// Start Server
async function start() {
  await initDB();
  initRedis();

  app.listen(PORT, '0.0.0.0', () => {
    console.log('==================================================');
    console.log(`🎮 GameHost Full-Stack Engine Running`);
    console.log(`📍 Local:   http://localhost:${PORT}`);
    console.log(`🌐 Public:  ${APP_BASE_URL}`);
    console.log(`💾 DB:      ${DB.isPostgres() ? 'PostgreSQL' : 'Persistent Local Storage'}`);
    console.log('==================================================');
  });
}

start();
