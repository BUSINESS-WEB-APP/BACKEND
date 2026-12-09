const errorHandler = (err, req, res, next) => {
  console.error(err.stack || err.message);

  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ message: messages.join(', ') });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({ message: `Duplicate value for ${field}` });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ message: `Invalid ${err.path}: ${err.value}` });
  }
  if (err.message && err.message.includes('Only image files')) {
    return res.status(400).json({ message: err.message });
  }

  const statusCode = err.statusCode || 500;
  const isProd500 = process.env.NODE_ENV === 'production' && statusCode >= 500;
  res.status(statusCode).json({
    message: isProd500 ? 'Internal Server Error' : err.message || 'Internal Server Error',
  });
};

module.exports = errorHandler;
