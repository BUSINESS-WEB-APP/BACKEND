const SEP_CLASS = '[\\s\\-_/]*';

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeCompact = (str = '') => String(str).toLowerCase().replace(/[^a-z0-9]/g, '');

const COLOR_FAMILIES = {
  black: ['black', 'obsidian', 'onyx', 'jet', 'ebony', 'noir', 'pitch'],
  white: ['white', 'ivory', 'ecru', 'snow', 'chalk', 'bone', 'cream'],
  beige: ['beige', 'cream', 'bone', 'sand', 'stone', 'oat', 'oatmeal', 'khaki', 'tan', 'taupe'],
  grey: ['grey', 'gray', 'charcoal', 'slate', 'ash', 'smoke', 'pewter', 'silver', 'graphite', 'cement', 'concrete'],
  green: ['green', 'olive', 'sage', 'moss', 'emerald', 'forest', 'mint', 'army', 'pine'],
  blue: ['blue', 'navy', 'indigo', 'cobalt', 'denim', 'cyan', 'azure', 'teal', 'sky'],
  brown: ['brown', 'espresso', 'mocha', 'chocolate', 'chestnut', 'walnut', 'camel', 'umber'],
  red: ['red', 'crimson', 'maroon', 'burgundy', 'wine', 'scarlet', 'rust'],
};

const COLOR_FAMILY_ALIASES = {
  black: 'black',
  white: 'white',
  beige: 'beige',
  grey: 'grey',
  gray: 'grey',
  green: 'green',
  blue: 'blue',
  brown: 'brown',
  red: 'red',
};

const KNOWN_SIZES = ['XXL', 'XL', 'XS', 'ONE SIZE', 'S', 'M', 'L', '28', '30', '32', '34', '36'];

function parseHexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return null;
  let clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Derive broad visual color families from a product hex code so new products
 * with arbitrary shade names (e.g., "Midnight" #0C0C0C, "Snow" #F5F5F5) match
 * customer color searches like "Black", "White", "Grey", "Beige".
 */
function getColorFamiliesFromHex(hex) {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return [];
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));

  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }

  const families = new Set();
  const maxDiff255 = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);

  if (l <= 0.145 && maxDiff255 <= 20) {
    families.add('black');
  } else if (l >= 0.88 && s < 0.45) {
    families.add('white');
    if (rgb.r >= rgb.b && (rgb.r - rgb.b >= 6 || l < 0.96)) {
      families.add('beige');
    }
  } else if (l >= 0.72 && l < 0.88 && h >= 22 && h <= 62 && s < 0.5) {
    families.add('beige');
  } else if (s < 0.18 && l > 0.145 && l < 0.86) {
    if (!(h >= 70 && h <= 165 && maxDiff255 >= 10)) {
      families.add('grey');
    }
  }

  if (maxDiff255 >= 10) {
    if (h >= 70 && h <= 165) families.add('green');
    else if (h >= 180 && h <= 260) families.add('blue');
    else if ((h >= 340 || h <= 16) && l < 0.58) families.add('red');
    else if (h > 16 && h <= 45 && l < 0.58 && s >= 0.2) families.add('brown');
    else if (h > 18 && h <= 55 && l >= 0.58 && s >= 0.18) families.add('beige');
  }

  return [...families];
}

function getCanonicalColorFamily(term = '') {
  const compact = normalizeCompact(term);
  return COLOR_FAMILY_ALIASES[compact] || null;
}

/**
 * Check whether a product matches a color filter/search term using both
 * color/shade names and HSL hex classification.
 */
function productMatchesColorTerm(product, rawTerm) {
  const trimmed = String(rawTerm || '').trim().toLowerCase();
  if (!trimmed) return true;

  const canonical = getCanonicalColorFamily(trimmed);
  const colorEntries = Array.isArray(product.colors) ? product.colors : [];
  const variantColors = (Array.isArray(product.variants) ? product.variants : [])
    .map((v) => String(v.color || '').trim().toLowerCase())
    .filter(Boolean);
  const tags = (Array.isArray(product.tags) ? product.tags : []).map((t) => String(t).toLowerCase());
  const prodName = String(product.name || '').toLowerCase();

  if (canonical) {
    const familyWords = COLOR_FAMILIES[canonical] || [canonical];
    const wordRegex = new RegExp(`\\b(${familyWords.map(escapeRegex).join('|')})\\b`, 'i');

    const matchesEntry = colorEntries.some(
      (c) => wordRegex.test(c?.name || '') || getColorFamiliesFromHex(c?.hex).includes(canonical)
    );
    if (matchesEntry) return true;
    if (variantColors.some((vc) => wordRegex.test(vc))) return true;
    if (tags.some((t) => wordRegex.test(t))) return true;
    if (wordRegex.test(prodName)) return true;
    return false;
  }

  const escaped = escapeRegex(trimmed);
  const shadeRegex = new RegExp(escaped, 'i');
  return (
    colorEntries.some((c) => shadeRegex.test(c?.name || '')) ||
    variantColors.some((vc) => shadeRegex.test(vc)) ||
    tags.some((t) => shadeRegex.test(t)) ||
    shadeRegex.test(prodName)
  );
}

/**
 * Extract structured search intents (size, price cap/range, availability, collections)
 * from natural search strings like "Black T-shirts – Size M" or "Products under ₹999".
 */
function parseSearchIntents(rawQuery = '') {
  let working = String(rawQuery || '').trim();
  let inferredGender = null;
  let inferredSize = null;
  let inferredMinPrice = null;
  let inferredMaxPrice = null;
  let inferredInStock = false;
  let inferredNewArrival = false;
  let inferredBestSeller = false;
  let hadStructuredIntent = false;

  // Explicit Section / Gender intent: e.g. "women oversized tee", "men's track pants", "unisex hoodie"
  if (/\b(?:women(?:'?s)?|ladies|girls?|female)\b/i.test(working)) {
    inferredGender = 'women';
    working = working.replace(/\b(?:women(?:'?s)?|ladies|girls?|female)\b/gi, ' ');
    hadStructuredIntent = true;
  } else if (/\b(?:men(?:'?s)?|menswear|male|guys?)\b/i.test(working)) {
    inferredGender = 'men';
    working = working.replace(/\b(?:men(?:'?s)?|menswear|male|guys?)\b/gi, ' ');
    hadStructuredIntent = true;
  } else if (/\bunisex\b/i.test(working)) {
    inferredGender = 'unisex';
    working = working.replace(/\bunisex\b/gi, ' ');
    hadStructuredIntent = true;
  }

  // Price range: e.g. "1000 to 2000" or "₹1000 - ₹2000"
  const rangeMatch = working.match(/₹?\s*(\d{2,6})\s*(?:to|-|–|—)\s*₹?\s*(\d{2,6})\b/i);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    inferredMinPrice = Math.min(a, b);
    inferredMaxPrice = Math.max(a, b);
    working = working.replace(rangeMatch[0], ' ');
    hadStructuredIntent = true;
  }

  // Max price: e.g. "under ₹999", "below 1500", "max 2000"
  const underMatch = working.match(/(?:under|below|less\s+than|up\s*to|upto|max)\s*₹?\s*(\d{2,6})\b/i);
  if (underMatch) {
    inferredMaxPrice = Number(underMatch[1]);
    working = working.replace(underMatch[0], ' ');
    hadStructuredIntent = true;
  }

  // Min price: e.g. "above ₹1500", "over 1000", "min 999"
  const overMatch = working.match(/(?:over|above|more\s+than|min(?:imum)?)\s*₹?\s*(\d{2,6})\b/i);
  if (overMatch) {
    inferredMinPrice = Number(overMatch[1]);
    working = working.replace(overMatch[0], ' ');
    hadStructuredIntent = true;
  }

  // Explicit Size intent: e.g. "– Size M", "Size: XL", "size 32"
  const sizeRegex =
    /(?:[-–—,|]*\s*\bsize\s*[:\-–—]?\s*)(xxl|xl|xs|one\s*size|28|30|32|34|36|s|m|l)\b/i;
  const sizeMatch = working.match(sizeRegex);
  if (sizeMatch) {
    const normalized = sizeMatch[1].replace(/\s+/g, ' ').toUpperCase();
    if (KNOWN_SIZES.includes(normalized)) {
      inferredSize = normalized;
      working = working.replace(sizeMatch[0], ' ');
      hadStructuredIntent = true;
    }
  }

  // Availability / Merchandising flags
  if (/\b(?:in\s*stock|available)\b/i.test(working)) {
    inferredInStock = true;
    working = working.replace(/\b(?:in\s*stock|available)\b/gi, ' ');
    hadStructuredIntent = true;
  }
  if (/\bnew\s*arrivals?\b/i.test(working)) {
    inferredNewArrival = true;
    working = working.replace(/\bnew\s*arrivals?\b/gi, ' ');
    hadStructuredIntent = true;
  }
  if (/\bbest\s*sellers?\b|\bbestsellers?\b/i.test(working)) {
    inferredBestSeller = true;
    working = working.replace(/\bbest\s*sellers?\b|\bbestsellers?\b/gi, ' ');
    hadStructuredIntent = true;
  }

  if (hadStructuredIntent) {
    working = working.replace(/\b(?:products?|items?|apparel|drops?|collection)\b/gi, ' ');
  }

  const cleanQuery = working
    .replace(/^[\s\-–—,|/:]+|[\s\-–—,|/:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    cleanQuery,
    inferredGender,
    inferredSize,
    inferredMinPrice,
    inferredMaxPrice,
    inferredInStock,
    inferredNewArrival,
    inferredBestSeller,
  };
}

/**
 * Tokenize a raw search string into normalized terms while preserving multi-word intent
 * and grouping variations like "t shirt", "t-shirts", "tshirt", "tee".
 */
function tokenizeSearchQuery(rawQuery = '') {
  const cleaned = String(rawQuery)
    .toLowerCase()
    .replace(/[–—/,|]+/g, ' ')
    .replace(/\bt[\s\-_]*shirts?\b/g, ' __tshirt__ ')
    .replace(/\btshirts?\b/g, ' __tshirt__ ')
    .trim();

  if (!cleaned) return [];

  const rawParts = cleaned.split(/\s+/).filter(Boolean);
  const tokens = [];
  for (const part of rawParts) {
    if (part === '__tshirt__') {
      if (!tokens.includes('__tshirt__')) tokens.push('__tshirt__');
      continue;
    }
    const stripped = part.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    if (!stripped) continue;
    if (stripped === 'tee' || stripped === 'tees') {
      if (!tokens.includes('__tshirt__')) tokens.push('__tshirt__');
      continue;
    }
    tokens.push(stripped);
  }
  return tokens;
}

/**
 * Build a regex for natural text fields that handles optional plural "s"
 * and optional spaces/hyphens/underscores/slashes in compound terms.
 */
function buildTokenRegex(token) {
  if (token === '__tshirt__') {
    return /(?:t[\s\-_/]*shirts?|tees?)/i;
  }

  const compact = normalizeCompact(token).slice(0, 36);
  if (!compact) return null;

  let stemChars = compact;
  let pluralSuffix = '';
  if (stemChars.length > 3 && stemChars.endsWith('s') && !stemChars.endsWith('ss')) {
    stemChars = stemChars.slice(0, -1);
    pluralSuffix = 's?';
  }

  if (stemChars.length >= 3) {
    const pattern = stemChars
      .split('')
      .map((ch) => escapeRegex(ch))
      .join(SEP_CLASS);
    return new RegExp(`${pattern}${pluralSuffix}`, 'i');
  }

  return new RegExp(`${escapeRegex(stemChars)}${pluralSuffix}`, 'i');
}

/**
 * Build a separator-agnostic regex specifically for SKU and slug fields
 * so "RF-TS-001", "RFTS001", and "RFTS001-OBS-S" all cross-match.
 */
function buildSkuRegex(token) {
  if (token === '__tshirt__') return /(?:t[\s\-_/]*shirts?|tees?)/i;
  const compact = normalizeCompact(token).slice(0, 36);
  if (!compact) return null;
  const pattern = compact
    .split('')
    .map((ch) => escapeRegex(ch))
    .join(SEP_CLASS);
  return new RegExp(pattern, 'i');
}

function damerauLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function scoreTokenAgainstWordList(compactToken, words) {
  if (!compactToken) return 0;
  let best = 0;
  const maxDist = compactToken.length >= 6 ? 2 : compactToken.length >= 3 ? 1 : 0;
  const singularTok =
    compactToken.length > 3 && compactToken.endsWith('s') && !compactToken.endsWith('ss')
      ? compactToken.slice(0, -1)
      : compactToken;

  for (const w of words) {
    if (!w) continue;
    if (w === compactToken || w === singularTok) {
      best = Math.max(best, 40);
      break;
    }
    if (w.startsWith(compactToken) || w.startsWith(singularTok)) {
      best = Math.max(best, 30);
    } else if (compactToken.length >= 3 && w.includes(compactToken)) {
      best = Math.max(best, 22);
    } else if (maxDist > 0 && Math.abs(w.length - compactToken.length) <= maxDist) {
      const d = damerauLevenshtein(compactToken, w);
      if (d <= maxDist) {
        best = Math.max(best, d === 1 ? 16 : 11);
      }
    }
  }
  return best;
}

function extractProductSearchTerms(product, parentCatById = new Map()) {
  const splitWords = (val) =>
    String(val || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);

  const nameWords = splitWords(product.name);
  const skuCompact = [
    normalizeCompact(product.sku),
    normalizeCompact(product.slug),
    ...(product.variants || []).map((v) => normalizeCompact(v.sku)),
  ].filter(Boolean);

  const catDoc = product.category || {};
  const parentCat = catDoc.parentCategory ? parentCatById.get(String(catDoc.parentCategory)) : null;
  const catWords = [
    ...splitWords(catDoc.name),
    ...splitWords(catDoc.slug),
    ...(parentCat ? [...splitWords(parentCat.name), ...splitWords(parentCat.slug)] : []),
  ];

  const metaWords = [
    ...(product.tags || []).flatMap((t) => splitWords(t)),
    ...(product.colors || []).flatMap((c) => splitWords(c.name)),
    ...(product.variants || []).flatMap((v) => splitWords(v.color)),
    ...splitWords(product.fitType),
    ...splitWords(product.shortDescription),
  ];

  const addBigrams = (arr) => {
    const out = [...arr];
    for (let i = 0; i < arr.length - 1; i += 1) {
      out.push(`${arr[i]}${arr[i + 1]}`);
    }
    return out;
  };

  return {
    nameWords: addBigrams(nameWords),
    nameCompact: normalizeCompact(product.name),
    skuCompact,
    catWords: addBigrams(catWords),
    catCompact: normalizeCompact(`${catDoc.name || ''} ${parentCat?.name || ''}`),
    metaWords: addBigrams(metaWords),
  };
}

/**
 * Score a product against tokenized search terms (including color family matching).
 */
function scoreProductMatch(product, tokens, parentCatById = new Map()) {
  if (!tokens.length) return { score: 0, matchedTokens: 0 };
  const terms = extractProductSearchTerms(product, parentCatById);
  let totalScore = 0;
  let matchedTokens = 0;

  for (const tok of tokens) {
    if (getCanonicalColorFamily(tok)) {
      if (productMatchesColorTerm(product, tok)) {
        matchedTokens += 1;
        totalScore += 32;
      }
      continue;
    }

    const candidates =
      tok === '__tshirt__' ? ['tshirt', 'tshirts', 'tee', 'tees'] : [normalizeCompact(tok)];

    let tokenBest = 0;
    for (const cTok of candidates) {
      if (!cTok) continue;
      if (terms.skuCompact.some((s) => s === cTok)) tokenBest = Math.max(tokenBest, 60);
      else if (terms.skuCompact.some((s) => s.includes(cTok))) tokenBest = Math.max(tokenBest, 42);

      if (terms.nameCompact.includes(cTok)) tokenBest = Math.max(tokenBest, 36);
      if (terms.catCompact.includes(cTok)) tokenBest = Math.max(tokenBest, 26);

      tokenBest = Math.max(
        tokenBest,
        scoreTokenAgainstWordList(cTok, terms.nameWords) * 1.25,
        scoreTokenAgainstWordList(cTok, terms.catWords) * 0.9,
        scoreTokenAgainstWordList(cTok, terms.metaWords) * 0.65
      );
    }

    if (tokenBest > 0) {
      matchedTokens += 1;
      totalScore += tokenBest;
    }
  }

  return { score: Math.round(totalScore), matchedTokens };
}

module.exports = {
  COLOR_FAMILIES,
  escapeRegex,
  normalizeCompact,
  getColorFamiliesFromHex,
  getCanonicalColorFamily,
  productMatchesColorTerm,
  parseSearchIntents,
  tokenizeSearchQuery,
  buildTokenRegex,
  buildSkuRegex,
  scoreProductMatch,
};
