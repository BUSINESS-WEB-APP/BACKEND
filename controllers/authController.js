const User = require('../models/User');
const { generateToken } = require('../utils/helpers');
const { invalidateUserCache } = require('../middleware/auth');
const googleSheets = require('../services/googleSheetsService');

exports.checkEmail = async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ message: 'Email is required' });
    }
    const exists = Boolean(await User.exists({ email }));
    res.json({ exists });
  } catch (err) {
    next(err);
  }
};

exports.register = async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const exists = await User.exists({ email: normalizedEmail });
    if (exists) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      phone: phone || '',
      role: 'customer',
      notifications: [
        {
          title: 'Welcome to REDVEIN',
          message: 'Your account is active. Use code RAW10 on your first drop.',
          type: 'promo',
          link: '/shop',
        },
      ],
    });

    const token = generateToken(user._id, user.role);
    googleSheets.queueSync(['customers']);
    res.status(201).json({
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        addresses: user.addresses,
        wishlist: user.wishlist,
        cart: user.cart || [],
        notifications: user.notifications,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const emailQuery =
      normalizedEmail === 'admin@redvein.in'
        ? { $in: ['admin@redvein.in', 'admin@rawform.in'] }
        : normalizedEmail;

    const user = await User.findOne({ email: emailQuery })
      .select('+password')
      .populate('wishlist');
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    if (!user.isActive) {
      return res.status(403).json({ message: 'Account disabled. Contact redvein.co@gmail.com.' });
    }

    User.updateOne({ _id: user._id }, { $set: { lastLogin: new Date() } }).catch(() => {});
    invalidateUserCache(user._id);

    const token = generateToken(user._id, user.role);
    res.json({
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        addresses: user.addresses,
        wishlist: user.wishlist,
        cart: user.cart || [],
        notifications: user.notifications,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.adminLogin = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const emailQuery =
      normalizedEmail === 'admin@redvein.in'
        ? { $in: ['admin@redvein.in', 'admin@rawform.in'] }
        : normalizedEmail;

    const user = await User.findOne({ email: emailQuery }).select('+password');
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    if (user.role !== 'admin') {
      return res.status(403).json({ message: 'Access denied: Not an administrator account' });
    }
    if (!user.isActive) {
      return res.status(403).json({ message: 'Administrator account is disabled' });
    }

    User.updateOne({ _id: user._id }, { $set: { lastLogin: new Date() } }).catch(() => {});
    invalidateUserCache(user._id);

    const token = generateToken(user._id, user.role);
    res.json({
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
      },
    });
  } catch (err) {
    next(err);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).populate('wishlist').lean();
    res.json({ user });
  } catch (err) {
    next(err);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const { name, phone, currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user._id).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'Account not found' });
    }

    if (name !== undefined && String(name).trim()) user.name = String(name).trim();
    if (phone !== undefined) user.phone = String(phone).trim();

    let passwordChanged = false;
    const hasCurrent = typeof currentPassword === 'string' && currentPassword.length > 0;
    const hasNew = typeof newPassword === 'string' && newPassword.length > 0;

    if (hasCurrent && !hasNew) {
      return res.status(400).json({ message: 'Please enter a new password' });
    }

    if (hasNew) {
      if (!hasCurrent) {
        return res.status(400).json({ message: 'Current password is required to set a new password' });
      }
      const match = await user.comparePassword(currentPassword);
      if (!match) {
        return res.status(400).json({ message: 'Current password is incorrect' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ message: 'New password must be at least 6 characters' });
      }
      user.password = newPassword;
      passwordChanged = true;
    }

    await user.save();
    invalidateUserCache(user._id);
    const clean = await User.findById(user._id).populate('wishlist').lean();
    googleSheets.queueSync(['customers']);
    res.json({
      message: passwordChanged
        ? 'Profile and password updated successfully'
        : 'Profile updated successfully',
      passwordChanged,
      user: clean,
    });
  } catch (err) {
    next(err);
  }
};

exports.addAddress = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const { label, fullName, phone, line1, line2, city, state, pincode, country, isDefault } = req.body;
    if (!fullName || !phone || !line1 || !city || !state || !pincode) {
      return res.status(400).json({ message: 'Please fill all required address fields' });
    }

    if (isDefault || user.addresses.length === 0) {
      user.addresses.forEach((a) => (a.isDefault = false));
    }

    user.addresses.push({
      label: label || 'Home',
      fullName,
      phone,
      line1,
      line2: line2 || '',
      city,
      state,
      pincode,
      country: country || 'India',
      isDefault: Boolean(isDefault || user.addresses.length === 0),
    });

    await user.save();
    invalidateUserCache(user._id);
    googleSheets.queueSync(['customers']);
    res.status(201).json({ addresses: user.addresses });
  } catch (err) {
    next(err);
  }
};

exports.updateAddress = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const addr = user.addresses.id(req.params.addrId);
    if (!addr) return res.status(404).json({ message: 'Address not found' });

    if (req.body.isDefault) {
      user.addresses.forEach((a) => (a.isDefault = false));
    }

    Object.assign(addr, req.body);
    await user.save();
    invalidateUserCache(user._id);
    googleSheets.queueSync(['customers']);
    res.json({ addresses: user.addresses });
  } catch (err) {
    next(err);
  }
};

exports.deleteAddress = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const addr = user.addresses.id(req.params.addrId);
    if (!addr) return res.status(404).json({ message: 'Address not found' });

    addr.deleteOne();
    if (user.addresses.length > 0 && !user.addresses.some((a) => a.isDefault)) {
      user.addresses[0].isDefault = true;
    }
    await user.save();
    invalidateUserCache(user._id);
    googleSheets.queueSync(['customers']);
    res.json({ addresses: user.addresses });
  } catch (err) {
    next(err);
  }
};

exports.toggleWishlist = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const pid = req.params.productId;
    const idx = user.wishlist.findIndex((id) => String(id) === pid);
    let added = false;
    if (idx > -1) {
      user.wishlist.splice(idx, 1);
    } else {
      user.wishlist.push(pid);
      added = true;
    }
    await user.save();
    invalidateUserCache(user._id);
    await user.populate('wishlist');
    res.json({ added, wishlist: user.wishlist });
  } catch (err) {
    next(err);
  }
};

exports.syncCart = async (req, res, next) => {
  try {
    const incoming = Array.isArray(req.body?.items) ? req.body.items : [];
    const normalized = incoming
      .filter((i) => i && i.productId && i.size && i.color)
      .map((i) => ({
        productId: i.productId,
        name: String(i.name || ''),
        slug: String(i.slug || ''),
        image: String(i.image || ''),
        size: String(i.size),
        color: String(i.color),
        sku: String(i.sku || ''),
        price: Number(i.price) || 0,
        mrp: Number(i.mrp) || 0,
        quantity: Math.max(1, Number(i.quantity) || 1),
        maxStock: Math.max(1, Number(i.maxStock) || 99),
      }));

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { cart: normalized } },
      { new: true }
    )
      .select('cart')
      .lean();
    invalidateUserCache(req.user._id);
    res.json({ cart: user?.cart || [] });
  } catch (err) {
    next(err);
  }
};

exports.markNotificationsRead = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    user.notifications.forEach((n) => (n.isRead = true));
    await user.save();
    invalidateUserCache(user._id);
    res.json({ notifications: user.notifications });
  } catch (err) {
    next(err);
  }
};

exports.forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email address is required' });

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(404).json({ message: 'No account found with this email address' });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    user.resetCode = code;
    user.resetCodeExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    res.json({
      message: 'A 6-digit password reset code has been generated.',
      // Returned in non-production environments for seamless local testing
      ...(process.env.NODE_ENV !== 'production' ? { devResetCode: code } : {}),
    });
  } catch (err) {
    next(err);
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ message: 'Email, reset code, and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select(
      '+resetCode +resetCodeExpires +password'
    );
    if (!user || !user.resetCode || user.resetCode !== String(code).trim()) {
      return res.status(400).json({ message: 'Invalid reset code' });
    }
    if (!user.resetCodeExpires || user.resetCodeExpires < new Date()) {
      return res.status(400).json({ message: 'Reset code has expired. Please request a new one.' });
    }

    user.password = newPassword;
    user.resetCode = undefined;
    user.resetCodeExpires = undefined;
    await user.save();
    invalidateUserCache(user._id);

    res.json({ message: 'Password reset successfully. You can now sign in.' });
  } catch (err) {
    next(err);
  }
};
