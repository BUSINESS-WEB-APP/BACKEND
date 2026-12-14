const SEP_CLASS = '[\\s\\-_/]*';

const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeCompact = (str = '') => String(str).toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Tokenize a raw search string into normalized terms while preserving multi-word intent
 * and grouping variations like "t shirt", "t-shirts", "tshirt", "tee".
 */
function tokenizeSearchQuery(rawQuery = '') {
  const cleaned = String(rawQuery)
    .toLowerCase()
    .replace(/[/,|]+/g, ' ')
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

  // Handle trailing plural "s" on natural words (e.g., pants -> pants?, shirts -> shirts?)
  let stemChars = compact;
  let pluralSuffix = '';
  if (stemChars.length > 3 && stemChars.endsWith('s') && !stemChars.endsWith('ss')) {
    stemChars = stemChars.slice(0, -1);
    pluralSuffix = 's?';
  }

  // Only allow separator flexibility on tokens >= 3 compact chars to avoid noisy single/two-char gaps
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

  // Add adjacent bigrams for compound terms (e.g. "track"+"pant" -> "trackpant", "t"+"shirt" -> "tshirt")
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
 * Score a product against tokenized search terms.
 * Returns { score, matchedTokens } where matchedTokens counts how many query tokens matched.
 */
function scoreProductMatch(product, tokens, parentCatById = new Map()) {
  if (!tokens.length) return { score: 0, matchedTokens: 0 };
  const terms = extractProductSearchTerms(product, parentCatById);
  let totalScore = 0;
  let matchedTokens = 0;

  for (const tok of tokens) {
    const candidates =
      tok === '__tshirt__' ? ['tshirt', 'tshirts', 'tee', 'tees'] : [normalizeCompact(tok)];

    let tokenBest = 0;
    for (const cTok of candidates) {
      if (!cTok) continue;
      // Direct compact substring in name, SKU, or category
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
  escapeRegex,
  normalizeCompact,
  tokenizeSearchQuery,
  buildTokenRegex,
  buildSkuRegex,
  scoreProductMatch,
};
