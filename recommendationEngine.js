/**
 * Personalized Recommendation Engine & Gamer Archetype Analyzer.
 * Learns from playtime (duration & frequency) to detect the player's gaming style
 * and personalizes game rankings.
 */

// Category dictionary with keywords
const CATEGORIES = {
  STRATEGY: {
    id: 'strategy',
    label: 'Strateji & Savunma',
    archetype: '⚔️ Taktik & Kule Savunması Ustası',
    keywords: ['defense', 'battle', 'tower', 'strategy', 'kingdom', 'war', 'army', 'base', 'knight', 'siege', 'tactics', 'empire', 'defend']
  },
  PUZZLE: {
    id: 'puzzle',
    label: 'Bulmaca & Zeka',
    archetype: '🧩 Mantık & Bulmaca Dehası',
    keywords: ['2048', 'puzzle', 'block', 'match', 'merge', 'cube', 'hidden', 'word', 'connect', 'grid', 'solitaire', 'sudoku', '10x10', 'mahjong', 'maze', 'math', 'guess', 'trivia', 'quiz']
  },
  ACTION: {
    id: 'action',
    label: 'Aksiyon & Arcade',
    archetype: '⚡ Hızlı Refleks & Aksiyon Tutkunu',
    keywords: ['run', 'jump', 'shooter', 'chaos', 'rush', 'blade', 'strike', 'fight', 'zombie', 'monster', 'bullet', 'alien', 'aim', 'smash', 'hunter', 'clash', 'dash']
  },
  SPORTS: {
    id: 'sports',
    label: 'Spor & Rekabet',
    archetype: '🏆 Spor & Hassas Vuruş Şampiyonu',
    keywords: ['football', 'bowling', 'darts', 'soccer', 'billiards', 'pool', 'golf', 'hockey', 'race', 'drift', 'bike', 'car', 'ball', 'tennis', 'basketball', 'kick']
  },
  CASUAL: {
    id: 'casual',
    label: 'Rahatlatıcı & ASMR',
    archetype: '🍃 Rahatlatıcı / ASMR & Simülatör Sever',
    keywords: ['asmr', 'slime', 'cut', 'grass', 'tycoon', 'idle', 'pet', 'shelter', 'simulator', 'clean', 'relax', 'farm', 'craft', 'care', 'dress', 'home', 'shop', 'clicker']
  }
};

function detectGameCategories(title = '', desc = '') {
  const text = `${title} ${desc}`.toLowerCase();
  const matched = [];
  for (const [key, cat] of Object.entries(CATEGORIES)) {
    const hits = cat.keywords.filter(k => text.includes(k)).length;
    if (hits > 0) {
      matched.push({ id: cat.id, hits });
    }
  }
  matched.sort((a, b) => b.hits - a.hits);
  return matched.length > 0 ? matched.map(m => m.id) : ['casual'];
}

function analyzeUserGamerStyle(playStats = [], catalog = []) {
  const catMap = new Map();
  catalog.forEach(g => catMap.set(g.id, g));

  const categoryPlaytime = {
    strategy: 0,
    puzzle: 0,
    action: 0,
    sports: 0,
    casual: 0
  };

  let totalSeconds = 0;
  for (const stat of playStats) {
    const game = catMap.get(stat.game_id);
    if (!game) continue;
    const cats = detectGameCategories(game.title, game.desc);
    const secs = stat.playtime_seconds || 0;
    totalSeconds += secs;
    for (const c of cats) {
      if (categoryPlaytime[c] !== undefined) {
        categoryPlaytime[c] += secs;
      }
    }
  }

  // Find dominant category
  let topCatKey = 'casual';
  let maxTime = -1;
  for (const [key, time] of Object.entries(categoryPlaytime)) {
    if (time > maxTime) {
      maxTime = time;
      topCatKey = key;
    }
  }

  const categoryObj = Object.values(CATEGORIES).find(c => c.id === topCatKey) || CATEGORIES.CASUAL;

  return {
    totalPlaytimeSeconds: totalSeconds,
    totalPlaytimeMinutes: Math.round(totalSeconds / 60),
    dominantCategory: topCatKey,
    archetypeTitle: totalSeconds > 60 ? categoryObj.archetype : '🌟 Yeni Kaşif Oyuncu',
    categoryDistribution: categoryPlaytime
  };
}

function generateRecommendations(catalog = [], playStats = [], favorites = new Set(), limit = 12) {
  const catMap = new Map();
  catalog.forEach(g => catMap.set(g.id, g));

  const style = analyzeUserGamerStyle(playStats, catalog);
  const preferredCat = style.dominantCategory;

  const scoredGames = catalog.map(g => {
    let score = 0;
    const cats = detectGameCategories(g.title, g.desc);

    // Category affinity
    if (cats.includes(preferredCat)) {
      score += 25;
    }

    // Downloaded bonus (convenience)
    if (g.downloaded) {
      score += 15;
    }

    // Favorite bonus
    if (favorites.has(g.id)) {
      score += 10;
    }

    // Play count history deduction to introduce new discoverable games
    const played = playStats.find(s => s.game_id === g.id);
    if (played) {
      score += 5; // familiarity
    }

    // Slight deterministic variation based on title hash
    let hash = 0;
    for (let i = 0; i < g.title.length; i++) hash = (hash << 5) - hash + g.title.charCodeAt(i);
    score += (Math.abs(hash) % 10);

    return { game: g, score, primaryCategory: cats[0] || 'casual' };
  });

  scoredGames.sort((a, b) => b.score - a.score);

  return {
    userStyle: style,
    recommendedGames: scoredGames.slice(0, limit).map(item => item.game)
  };
}

module.exports = {
  CATEGORIES,
  detectGameCategories,
  analyzeUserGamerStyle,
  generateRecommendations
};
