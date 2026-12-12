const jwt = require('jsonwebtoken');
const User = require('../models/User');
const cache = require('../utils/cache');

const USER_CACHE_TTL_MS = 20000;

async function fetchCachedUser(userId) {
  const key = `auth:user:${userId}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const user = await User.findById(userId).select('-password').lean();
  if (user) {
    cache.set(key, user, USER_CACHE_TTL_MS);
  }
  return user;
}

const invalidateUserCache = (userId) => {
  if (userId) cache.del(`auth:user:${String(userId)}`);
};

const protect = async (req, res, next) => {
  try {
    let token = '';
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }
    if (!token) {
      return res.status(401).json({ message: 'Not authorized, no token provided' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await fetchCachedUser(decoded.id);
    if (!user) {
      return res.status(401).json({ message: 'Not authorized, user not found' });
    }
    if (!user.isActive) {
      return res.status(403).json({ message: 'Your account has been disabled. Please contact support.' });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: 'Not authorized, invalid or expired token' });
  }
};

const optionalAuth = async (req, res, next) => {
  try {
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      const token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await fetchCachedUser(decoded.id);
      if (user && user.isActive) {
        req.user = user;
      }
    }
  } catch {
    // Ignore invalid optional token for guest flows
  }
  next();
};

const adminOnly = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Access denied: Admin privileges required' });
  }
  next();
};

module.exports = { protect, optionalAuth, adminOnly, invalidateUserCache };
