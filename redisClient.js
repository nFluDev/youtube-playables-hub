/**
 * Redis Client with In-Memory fallback
 */
const Redis = require('ioredis');

const REDIS_URL = process.env.REDIS_URL || process.env.REDIS;
let redis = null;
let isConnected = false;

// In-memory cache fallback
const memoryCache = new Map();
const memoryExpirations = new Map();

function initRedis() {
  if (REDIS_URL) {
    try {
      redis = new Redis(REDIS_URL, {
        maxRetriesPerRequest: 2,
        connectTimeout: 3000,
        lazyConnect: true
      });

      redis.connect().then(() => {
        console.log('✓ Connected to Redis');
        isConnected = true;
      }).catch(err => {
        console.warn('Redis connection failed (' + err.message + '). Using in-memory cache.');
        redis = null;
        isConnected = false;
      });

      redis.on('error', (err) => {
        // Suppress repeated connection logs
      });
    } catch(e) {
      console.warn('Redis initialization error. Using in-memory cache.');
      redis = null;
      isConnected = false;
    }
  } else {
    console.log('ℹ No REDIS_URL provided. Running with fast in-memory cache.');
  }
}

const Cache = {
  async get(key) {
    if (isConnected && redis) {
      try {
        return await redis.get(key);
      } catch(e) {}
    }
    const exp = memoryExpirations.get(key);
    if (exp && exp < Date.now()) {
      memoryCache.delete(key);
      memoryExpirations.delete(key);
      return null;
    }
    return memoryCache.get(key) || null;
  },

  async set(key, value, expireSeconds = 0) {
    if (isConnected && redis) {
      try {
        if (expireSeconds > 0) {
          return await redis.set(key, value, 'EX', expireSeconds);
        }
        return await redis.set(key, value);
      } catch(e) {}
    }
    memoryCache.set(key, value);
    if (expireSeconds > 0) {
      memoryExpirations.set(key, Date.now() + (expireSeconds * 1000));
    }
    return 'OK';
  },

  async del(key) {
    if (isConnected && redis) {
      try {
        return await redis.del(key);
      } catch(e) {}
    }
    memoryCache.delete(key);
    memoryExpirations.delete(key);
    return 1;
  }
};

module.exports = { initRedis, Cache };
