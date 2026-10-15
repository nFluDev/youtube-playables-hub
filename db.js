/**
 * Database Connection & Migration Layer
 * Supports PostgreSQL with seamless fallback to SQLite/JSON when Postgres is not running.
 */
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

let pool = null;
let isPostgres = false;

// Fallback JSON DB path
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const FALLBACK_DB_PATH = path.join(DATA_DIR, 'local_db.json');

function getFallbackData() {
  let data = { users: [], favorites: [], playStats: [], gameSaves: [], passwordResets: [] };
  if (fs.existsSync(FALLBACK_DB_PATH)) {
    try {
      data = { ...data, ...JSON.parse(fs.readFileSync(FALLBACK_DB_PATH, 'utf-8')) };
    } catch(e) {}
  }
  // Guarantee local player profile exists (id: 1) for Dockersız Local Play
  if (!data.users.some(u => u.id === 1)) {
    data.users.unshift({
      id: 1,
      email: 'local@gamehost.dev',
      username: 'Yerel Oyuncu',
      password_hash: 'local_nopassword',
      avatar_url: null,
      created_at: new Date().toISOString()
    });
    saveFallbackData(data);
  }
  return data;
}

function saveFallbackData(data) {
  try {
    fs.writeFileSync(FALLBACK_DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch(e) {
    console.warn('[DB Fallback] Save error:', e);
  }
}

async function initDB() {
  const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRESQL_URL;
  if (DATABASE_URL) {
    try {
      const isLocal = DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1') || DATABASE_URL.includes('@postgres:');
      const forceSsl = process.env.PGSSL === 'true' || (!isLocal && !DATABASE_URL.includes('sslmode=disable'));

      pool = new Pool({
        connectionString: DATABASE_URL,
        ssl: forceSsl ? { rejectUnauthorized: false } : false,
        connectionTimeoutMillis: 8000
      });

      // Test connection with automatic SSL fallback retry
      let client;
      try {
        client = await pool.connect();
      } catch (connErr) {
        if (connErr.message && (connErr.message.includes('does not support SSL') || connErr.message.includes('SSL is not enabled'))) {
          console.log('ℹ PostgreSQL server does not support SSL. Retrying without SSL...');
          await pool.end().catch(() => {});
          pool = new Pool({
            connectionString: DATABASE_URL,
            ssl: false,
            connectionTimeoutMillis: 8000
          });
          client = await pool.connect();
        } else {
          throw connErr;
        }
      }

      console.log('✓ Connected to PostgreSQL database');
      isPostgres = true;

      // Run Migrations
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          email VARCHAR(255) UNIQUE NOT NULL,
          username VARCHAR(100) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          avatar_url VARCHAR(500),
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS favorites (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          game_id VARCHAR(100) NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          UNIQUE(user_id, game_id)
        );

        CREATE TABLE IF NOT EXISTS play_stats (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          game_id VARCHAR(100) NOT NULL,
          playtime_seconds INTEGER DEFAULT 0,
          play_count INTEGER DEFAULT 1,
          last_played_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          UNIQUE(user_id, game_id)
        );

        CREATE TABLE IF NOT EXISTS game_saves (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          game_id VARCHAR(100) NOT NULL,
          save_data TEXT,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          UNIQUE(user_id, game_id)
        );

        CREATE TABLE IF NOT EXISTS password_resets (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          token VARCHAR(255) UNIQUE NOT NULL,
          expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
          used BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        INSERT INTO users (id, email, username, password_hash)
        VALUES (1, 'local@gamehost.dev', 'Yerel Oyuncu', 'local_nopassword')
        ON CONFLICT (id) DO NOTHING;
      `);
      client.release();
      return;
    } catch(err) {
      console.warn('PostgreSQL connection failed (' + err.message + '). Using local persistence layer.');
      pool = null;
      isPostgres = false;
    }
  } else {
    console.log('ℹ No DATABASE_URL provided. Running with persistent local storage engine.');
  }
}

// Universal query / persistence methods
const DB = {
  isPostgres: () => isPostgres,

  async findUserByEmail(email) {
    if (isPostgres && pool) {
      const res = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
      return res.rows[0];
    }
    const data = getFallbackData();
    return data.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  },

  async findUserByUsername(username) {
    if (isPostgres && pool) {
      const res = await pool.query('SELECT * FROM users WHERE LOWER(username) = LOWER($1)', [username]);
      return res.rows[0];
    }
    const data = getFallbackData();
    return data.users.find(u => u.username.toLowerCase() === username.toLowerCase());
  },

  async findUserById(id) {
    if (isPostgres && pool) {
      const res = await pool.query('SELECT id, email, username, avatar_url, created_at FROM users WHERE id = $1', [id]);
      return res.rows[0];
    }
    const data = getFallbackData();
    const u = data.users.find(x => x.id === parseInt(id));
    if (!u) return null;
    return { id: u.id, email: u.email, username: u.username, avatar_url: u.avatar_url, created_at: u.created_at };
  },

  async createUser(email, username, passwordHash) {
    if (isPostgres && pool) {
      const res = await pool.query(
        'INSERT INTO users (email, username, password_hash) VALUES ($1, $2, $3) RETURNING id, email, username, avatar_url, created_at',
        [email, username, passwordHash]
      );
      return res.rows[0];
    }
    const data = getFallbackData();
    const newUser = {
      id: Date.now(),
      email,
      username,
      password_hash: passwordHash,
      avatar_url: null,
      created_at: new Date().toISOString()
    };
    data.users.push(newUser);
    saveFallbackData(data);
    return { id: newUser.id, email: newUser.email, username: newUser.username, avatar_url: newUser.avatar_url, created_at: newUser.created_at };
  },

  async updateUserPassword(userId, newPasswordHash) {
    if (isPostgres && pool) {
      await pool.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [newPasswordHash, userId]);
      return true;
    }
    const data = getFallbackData();
    const u = data.users.find(x => x.id === parseInt(userId));
    if (u) {
      u.password_hash = newPasswordHash;
      saveFallbackData(data);
      return true;
    }
    return false;
  },

  async updateUserAvatar(userId, avatarUrl) {
    if (isPostgres && pool) {
      await pool.query('UPDATE users SET avatar_url = $1, updated_at = NOW() WHERE id = $2', [avatarUrl, userId]);
      return true;
    }
    const data = getFallbackData();
    const u = data.users.find(x => x.id === parseInt(userId));
    if (u) {
      u.avatar_url = avatarUrl;
      saveFallbackData(data);
      return true;
    }
    return false;
  },

  // Favorites
  async getUserFavorites(userId) {
    if (isPostgres && pool) {
      const res = await pool.query('SELECT game_id FROM favorites WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
      return res.rows.map(r => r.game_id);
    }
    const data = getFallbackData();
    return data.favorites.filter(f => f.user_id === parseInt(userId)).map(f => f.game_id);
  },

  async addFavorite(userId, gameId) {
    if (isPostgres && pool) {
      await pool.query('INSERT INTO favorites (user_id, game_id) VALUES ($1, $2) ON CONFLICT (user_id, game_id) DO NOTHING', [userId, gameId]);
      return true;
    }
    const data = getFallbackData();
    if (!data.favorites.some(f => f.user_id === parseInt(userId) && f.game_id === gameId)) {
      data.favorites.push({ user_id: parseInt(userId), game_id: gameId, created_at: new Date().toISOString() });
      saveFallbackData(data);
    }
    return true;
  },

  async removeFavorite(userId, gameId) {
    if (isPostgres && pool) {
      await pool.query('DELETE FROM favorites WHERE user_id = $1 AND game_id = $2', [userId, gameId]);
      return true;
    }
    const data = getFallbackData();
    data.favorites = data.favorites.filter(f => !(f.user_id === parseInt(userId) && f.game_id === gameId));
    saveFallbackData(data);
    return true;
  },

  // Play Stats & Heartbeats
  async recordPlaytime(userId, gameId, seconds) {
    if (isPostgres && pool) {
      await pool.query(`
        INSERT INTO play_stats (user_id, game_id, playtime_seconds, play_count, last_played_at)
        VALUES ($1, $2, $3, 1, NOW())
        ON CONFLICT (user_id, game_id) DO UPDATE SET
          playtime_seconds = play_stats.playtime_seconds + $3,
          play_count = play_stats.play_count + 1,
          last_played_at = NOW()
      `, [userId, gameId, seconds]);
      return true;
    }
    const data = getFallbackData();
    const stat = data.playStats.find(s => s.user_id === parseInt(userId) && s.game_id === gameId);
    if (stat) {
      stat.playtime_seconds += seconds;
      stat.play_count += 1;
      stat.last_played_at = new Date().toISOString();
    } else {
      data.playStats.push({
        user_id: parseInt(userId),
        game_id: gameId,
        playtime_seconds: seconds,
        play_count: 1,
        last_played_at: new Date().toISOString()
      });
    }
    saveFallbackData(data);
    return true;
  },

  async getUserPlayStats(userId) {
    if (isPostgres && pool) {
      const res = await pool.query('SELECT * FROM play_stats WHERE user_id = $1 ORDER BY playtime_seconds DESC', [userId]);
      return res.rows;
    }
    const data = getFallbackData();
    return data.playStats.filter(s => s.user_id === parseInt(userId)).sort((a,b) => b.playtime_seconds - a.playtime_seconds);
  },

  // Password Resets
  async createPasswordReset(userId, token, expiresAt) {
    if (isPostgres && pool) {
      await pool.query('INSERT INTO password_resets (user_id, token, expires_at) VALUES ($1, $2, $3)', [userId, token, expiresAt]);
      return true;
    }
    const data = getFallbackData();
    data.passwordResets.push({ user_id: parseInt(userId), token, expires_at: expiresAt.toISOString(), used: false });
    saveFallbackData(data);
    return true;
  },

  async verifyPasswordResetToken(token) {
    if (isPostgres && pool) {
      const res = await pool.query('SELECT * FROM password_resets WHERE token = $1 AND used = FALSE AND expires_at > NOW()', [token]);
      return res.rows[0];
    }
    const data = getFallbackData();
    const now = new Date().toISOString();
    return data.passwordResets.find(r => r.token === token && !r.used && r.expires_at > now);
  },

  async markPasswordResetUsed(token) {
    if (isPostgres && pool) {
      await pool.query('UPDATE password_resets SET used = TRUE WHERE token = $1', [token]);
      return true;
    }
    const data = getFallbackData();
    const r = data.passwordResets.find(x => x.token === token);
    if (r) {
      r.used = true;
      saveFallbackData(data);
    }
    return true;
  }
};

module.exports = { initDB, DB };
