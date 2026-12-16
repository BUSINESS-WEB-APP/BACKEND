require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const Category = require('../models/Category');
const Product = require('../models/Product');
const Banner = require('../models/Banner');
const Coupon = require('../models/Coupon');
const Offer = require('../models/Offer');
const Order = require('../models/Order');
const Review = require('../models/Review');
const Enquiry = require('../models/Enquiry');
const SiteSettings = require('../models/SiteSettings');

const seed = async () => {
  await connectDB();

  console.log('Clearing existing collections...');
  await Promise.all([
    User.deleteMany({}),
    Category.deleteMany({}),
    Product.deleteMany({}),
    Banner.deleteMany({}),
    Coupon.deleteMany({}),
    Offer.deleteMany({}),
    Order.deleteMany({}),
    Review.deleteMany({}),
    Enquiry.deleteMany({}),
    SiteSettings.deleteMany({}),
  ]);

  console.log('Creating users...');
  const admin = await User.create({
    name: 'Vikram Rathore (Admin)',
    email: 'admin@redvein.in',
    password: 'Admin@123',
    phone: '+91 9677493165',
    role: 'admin',
  });

  const customer1 = await User.create({
    name: 'Arjun Mehta',
    email: 'arjun@example.com',
    password: 'Customer@123',
    phone: '+91 98111 22334',
    role: 'customer',
    addresses: [
      {
        label: 'Home',
        fullName: 'Arjun Mehta',
        phone: '+91 98111 22334',
        line1: '402, Skylark Residency, Bandra West',
        line2: 'Near Carter Road',
        city: 'Mumbai',
        state: 'Maharashtra',
        pincode: '400050',
        country: 'India',
        isDefault: true,
      },
    ],
    notifications: [
      {
        title: 'Welcome to REDVEIN',
        message: 'Enjoy 10% off on Drop 04 essentials with code RAW10.',
        type: 'promo',
        link: '/shop',
      },
    ],
  });

  const customer2 = await User.create({
    name: 'Kabir Sharma',
    email: 'kabir@example.com',
    password: 'Customer@123',
    phone: '+91 99000 55667',
    role: 'customer',
    addresses: [
      {
        label: 'Studio',
        fullName: 'Kabir Sharma',
        phone: '+91 99000 55667',
        line1: '18, Indiranagar 100ft Road',
        line2: 'HAL 2nd Stage',
        city: 'Bengaluru',
        state: 'Karnataka',
        pincode: '560038',
        country: 'India',
        isDefault: true,
      },
    ],
  });

  console.log('Creating categories...');
  const categoriesData = [
    {
      name: 'T-Shirts',
      slug: 't-shirts',
      description: '240 GSM combed cotton boxy & essential everyday tees.',
      image: '/uploads/catalog/tee-black.jpg',
      displayOrder: 1,
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Shirts',
      slug: 'shirts',
      description: 'Structured utility overshirts and camp-collar streetwear shirts.',
      image: '/uploads/catalog/shirt-olive.jpg',
      displayOrder: 2,
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Hoodies & Sweatshirts',
      slug: 'hoodies-sweatshirts',
      description: '420 GSM French terry acid-washed hoodies and heavy crewnecks.',
      image: '/uploads/catalog/hoodie-charcoal.jpg',
      displayOrder: 3,
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Bottom Wear',
      slug: 'bottom-wear',
      description: 'Track pants, ripstop utility cargos, and vintage-washed wide-leg denim.',
      image: '/uploads/catalog/cargo-black.jpg',
      displayOrder: 4,
      status: 'available',
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Caps',
      slug: 'caps',
      description: '6-panel structured twill & brushed cotton streetwear caps — Drop releasing soon.',
      image: '/uploads/catalog/category-caps.jpg',
      displayOrder: 5,
      status: 'coming_soon',
      showInNavbar: true,
      showOnHome: true,
    },
  ];
  const topCategories = await Category.insertMany(categoriesData);
  const topMap = Object.fromEntries(topCategories.map((c) => [c.slug, c._id]));

  const subCategoriesData = [
    {
      name: 'Oversized T-Shirts',
      slug: 'oversized-t-shirts',
      description: 'Drop-shoulder 260 GSM architectural silhouettes & graphic drops.',
      image: '/uploads/catalog/tee-cream.jpg',
      parentCategory: topMap['t-shirts'],
      displayOrder: 1,
      status: 'available',
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Full Sleeve T-Shirts',
      slug: 'full-sleeve-t-shirts',
      description: '260 GSM heavyweight drop-shoulder full sleeve streetwear tees — Drop releasing soon.',
      image: '/uploads/catalog/category-full-sleeve-tshirts.jpg',
      parentCategory: topMap['t-shirts'],
      displayOrder: 2,
      status: 'coming_soon',
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Track Pants',
      slug: 'track-pants',
      description: 'Relaxed piping-detail and nylon ripstop streetwear track pants.',
      image: '/uploads/catalog/cargo-black-detail.jpg',
      parentCategory: topMap['bottom-wear'],
      displayOrder: 1,
      status: 'available',
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Cargo Pants',
      slug: 'cargo-pants',
      description: 'Multi-pocket articulated utility cargos in wide-leg silhouettes.',
      image: '/uploads/catalog/cargo-black.jpg',
      parentCategory: topMap['bottom-wear'],
      displayOrder: 2,
      status: 'available',
      showInNavbar: true,
      showOnHome: true,
    },
    {
      name: 'Baggy Jeans',
      slug: 'baggy-jeans',
      description: '13.5 oz enzyme & ozone-washed rigid wide-leg denim.',
      image: '/uploads/catalog/denim-washed.jpg',
      parentCategory: topMap['bottom-wear'],
      displayOrder: 3,
      status: 'available',
      showInNavbar: true,
      showOnHome: true,
    },
  ];
  const subCategories = await Category.insertMany(subCategoriesData);
  const categories = [...topCategories, ...subCategories];
  const catMap = Object.fromEntries(categories.map((c) => [c.slug, c._id]));

  const buildVariants = (prefix, colors, sizes = ['S', 'M', 'L', 'XL'], stock = 18) => {
    const out = [];
    for (const c of colors) {
      for (const s of sizes) {
        out.push({
          size: s,
          color: c.name,
          sku: `${prefix}-${c.name.slice(0, 3).toUpperCase()}-${s}`,
          stock,
        });
      }
    }
    return out;
  };

  console.log('Creating products...');
  const productsData = [
    {
      name: 'CORE 240GSM BOXY TEE // OBSIDIAN',
      slug: 'core-240gsm-boxy-tee-obsidian',
      sku: 'RF-TS-001',
      shortDescription: 'Heavyweight 240 GSM combed cotton boxy silhouette in pitch obsidian.',
      description:
        'Engineered for daily armor. Our Core Boxy Tee features a thick 1.2-inch ribbed mock collar, dropped shoulders, and double-needle blind-stitch hems for clean architectural drape.',
      category: catMap['t-shirts'],
      price: 1699,
      discountPrice: 1299,
      images: [
        { url: '/uploads/catalog/tee-black.jpg', alt: 'Core Boxy Tee Obsidian Front' },
        { url: '/uploads/catalog/tee-black-back.jpg', alt: 'Core Boxy Tee Obsidian Back' },
      ],
      colors: [{ name: 'Obsidian', hex: '#111111' }],
      variants: buildVariants('RFTS001', [{ name: 'Obsidian' }], ['S', 'M', 'L', 'XL'], 22),
      isNewArrival: true,
      isBestSeller: true,
      isFeatured: true,
      tags: ['boxy', '240gsm', 'essential', 'black'],
      fitType: 'Boxy Streetwear Fit',
      sizeGuideType: 'tops',
      soldCount: 84,
      ratingAvg: 4.8,
      ratingCount: 2,
    },
    {
      name: 'MONOLITH GRAPHIC OVERSIZED TEE // BONE',
      slug: 'monolith-graphic-oversized-tee-bone',
      sku: 'RF-OT-002',
      shortDescription: '260 GSM drop-shoulder oversized tee with minimalist architectural back print.',
      description:
        'Screen-printed with high-density matte water-based ink on custom-milled bone organic jersey. Relaxed sleeves and elongated drop-shoulder cut.',
      category: catMap['oversized-t-shirts'],
      price: 1999,
      discountPrice: 1599,
      images: [
        { url: '/uploads/catalog/tee-cream.jpg', alt: 'Monolith Oversized Tee Bone Back' },
        { url: '/uploads/catalog/hero-2.jpg', alt: 'Monolith Oversized Tee Editorial Fit' },
      ],
      colors: [{ name: 'Bone Cream', hex: '#EFECE4' }],
      variants: buildVariants('RFOT002', [{ name: 'Bone Cream' }], ['S', 'M', 'L', 'XL', 'XXL'], 16),
      isNewArrival: true,
      isBestSeller: true,
      isFeatured: true,
      tags: ['oversized', 'graphic', 'cream', '260gsm'],
      fitType: 'Oversized Drop-Shoulder',
      sizeGuideType: 'tops',
      soldCount: 112,
      ratingAvg: 4.9,
      ratingCount: 1,
    },
    {
      name: 'ACID WASH ARCHIVE HOODIE // CHARCOAL',
      slug: 'acid-wash-archive-hoodie-charcoal',
      sku: 'RF-HD-003',
      shortDescription: '420 GSM French terry heavyweight hoodie with enzyme stone wash.',
      description:
        'Built like outerwear. Cut from 420 GSM unbrushed French terry with a double-layered structured hood, kangaroo pocket, and vintage enzyme stone wash.',
      category: catMap['hoodies-sweatshirts'],
      price: 3999,
      discountPrice: 3299,
      images: [
        { url: '/uploads/catalog/hoodie-charcoal.jpg', alt: 'Acid Wash Archive Hoodie Front' },
        { url: '/uploads/catalog/hero-1.jpg', alt: 'Acid Wash Archive Hoodie Campaign' },
      ],
      colors: [{ name: 'Washed Charcoal', hex: '#383A3D' }],
      variants: buildVariants('RFHD003', [{ name: 'Washed Charcoal' }], ['S', 'M', 'L', 'XL'], 14),
      isNewArrival: true,
      isBestSeller: true,
      isFeatured: true,
      tags: ['hoodie', '420gsm', 'acid-wash', 'winter'],
      fabricAndCare: '100% Cotton 420 GSM Heavy French Terry. Gentle cold wash.',
      fitType: 'Boxy Cropped Hoodie',
      sizeGuideType: 'hoodies',
      soldCount: 95,
      ratingAvg: 5.0,
      ratingCount: 1,
    },
    {
      name: 'SECTOR UTILITY OVERSHIRT // OLIVE SLATE',
      slug: 'sector-utility-overshirt-olive-slate',
      sku: 'RF-SH-004',
      shortDescription: '310 GSM brushed cotton twill overshirt with dual chest bellow pockets.',
      description:
        'Versatile layering piece bridging tailored workwear and contemporary streetwear. Features matte tonal corozo buttons, reinforced elbow seams, and dual flap chest pockets.',
      category: catMap['shirts'],
      price: 3299,
      discountPrice: 2699,
      images: [
        { url: '/uploads/catalog/shirt-olive.jpg', alt: 'Sector Utility Overshirt Olive Front' },
        { url: '/uploads/catalog/shirt-olive-detail.jpg', alt: 'Sector Utility Overshirt Olive Side Profile' },
      ],
      colors: [{ name: 'Olive Slate', hex: '#5D6658' }],
      variants: buildVariants('RFSH004', [{ name: 'Olive Slate' }], ['S', 'M', 'L', 'XL'], 12),
      isNewArrival: true,
      isBestSeller: false,
      isFeatured: true,
      tags: ['overshirt', 'utility', 'twill', 'olive'],
      fabricAndCare: '100% Brushed Cotton Twill 310 GSM.',
      fitType: 'Relaxed Layering Fit',
      sizeGuideType: 'tops',
      soldCount: 41,
    },
    {
      name: 'TACTICAL WIDE CARGO TROUSER // PITCH BLACK',
      slug: 'tactical-wide-cargo-trouser-pitch-black',
      sku: 'RF-BW-005',
      shortDescription: 'Wide-leg nylon-cotton ripstop cargos with integrated webbing belt.',
      description:
        'Articulated knee pleats, concealed snap-flap thigh cargo pockets, and adjustable drawcord hems allow effortless conversion from straight-leg to cinched silhouette.',
      category: catMap['cargo-pants'],
      price: 3499,
      discountPrice: 2899,
      images: [
        { url: '/uploads/catalog/cargo-black.jpg', alt: 'Tactical Wide Cargo Trouser Black Front' },
        { url: '/uploads/catalog/cargo-black-detail.jpg', alt: 'Tactical Wide Cargo Trouser Side Detail' },
      ],
      colors: [{ name: 'Pitch Black', hex: '#141414' }],
      variants: buildVariants('RFBW005', [{ name: 'Pitch Black' }], ['28', '30', '32', '34', '36'], 15),
      isNewArrival: false,
      isBestSeller: true,
      isFeatured: true,
      tags: ['cargo', 'wide-leg', 'ripstop', 'utility'],
      fabricAndCare: '70% Cotton / 30% Nylon Technical Ripstop.',
      fitType: 'Wide-Leg Relaxed',
      sizeGuideType: 'bottoms',
      soldCount: 78,
    },
    {
      name: 'CONCRETE GRID OVERSIZED TEE // WASHED SLATE',
      slug: 'concrete-grid-oversized-tee-washed-slate',
      sku: 'RF-OT-006',
      shortDescription: 'Tonal puff-print brutalist graphic on vintage pigment-dyed slate jersey.',
      description:
        'Garment-dyed 260 GSM heavyweight tee featuring subtle tonal architectural linework on the chest. Pre-shrunk for zero torque after wash.',
      category: catMap['oversized-t-shirts'],
      price: 1899,
      discountPrice: 1499,
      images: [
        { url: '/uploads/catalog/tee-graphic.jpg', alt: 'Concrete Grid Oversized Tee Front' },
      ],
      colors: [{ name: 'Washed Slate', hex: '#3D4043' }],
      variants: buildVariants('RFOT006', [{ name: 'Washed Slate' }], ['S', 'M', 'L', 'XL'], 10),
      isNewArrival: true,
      isBestSeller: false,
      isFeatured: false,
      tags: ['graphic', 'oversized', 'pigment-dyed'],
      fitType: 'Oversized Boxy',
      sizeGuideType: 'tops',
      soldCount: 36,
    },
    {
      name: 'STUDIO CREWNECK SWEATSHIRT // WARM STONE',
      slug: 'studio-crewneck-sweatshirt-warm-stone',
      sku: 'RF-HD-007',
      shortDescription: 'Minimalist 400 GSM loopback crewneck sweatshirt in muted warm stone.',
      description:
        'Clean, unbranded architectural crewneck crafted with side-rib gussets and oversized cuffs for enduring daily comfort.',
      category: catMap['hoodies-sweatshirts'],
      price: 3199,
      discountPrice: 2599,
      images: [
        { url: '/uploads/catalog/sweatshirt-sand.jpg', alt: 'Studio Crewneck Warm Stone' },
      ],
      colors: [{ name: 'Warm Stone', hex: '#D2C8B8' }],
      variants: [
        { size: 'S', color: 'Warm Stone', sku: 'RFHD007-WAR-S', stock: 3 },
        { size: 'M', color: 'Warm Stone', sku: 'RFHD007-WAR-M', stock: 4 },
        { size: 'L', color: 'Warm Stone', sku: 'RFHD007-WAR-L', stock: 2 },
        { size: 'XL', color: 'Warm Stone', sku: 'RFHD007-WAR-XL', stock: 3 },
      ],
      isNewArrival: false,
      isBestSeller: true,
      isFeatured: true,
      tags: ['sweatshirt', 'crewneck', 'stone', 'minimal'],
      fitType: 'Relaxed Drop-Shoulder',
      sizeGuideType: 'hoodies',
      soldCount: 64,
    },
    {
      name: 'VINTAGE WASH BAGGY DENIM // ASH BLACK',
      slug: 'vintage-wash-baggy-denim-ash-black',
      sku: 'RF-BW-008',
      shortDescription: '13.5 oz non-stretch selvedge-inspired wide baggy jeans in ash fade.',
      description:
        'Relaxed through the hip and thigh with a clean puddle hem over sneakers. Whiskered and ozone-washed for authentic vintage character with minimal water waste.',
      category: catMap['baggy-jeans'],
      price: 3699,
      discountPrice: 2999,
      images: [
        { url: '/uploads/catalog/denim-washed.jpg', alt: 'Vintage Wash Baggy Denim Ash Black' },
      ],
      colors: [{ name: 'Ash Black', hex: '#4B4E52' }],
      variants: buildVariants('RFBW008', [{ name: 'Ash Black' }], ['28', '30', '32', '34', '36'], 11),
      isNewArrival: true,
      isBestSeller: false,
      isFeatured: true,
      tags: ['denim', 'baggy', 'jeans', 'washed'],
      fabricAndCare: '100% Cotton 13.5oz Rigid Denim.',
      fitType: 'Wide Baggy Fit',
      sizeGuideType: 'bottoms',
      soldCount: 52,
    },
    {
      name: 'RELAXED PIPING TRACK PANT // OBSIDIAN',
      slug: 'relaxed-piping-track-pant-obsidian',
      sku: 'RF-BW-011',
      shortDescription: '320 GSM heavyweight matte nylon-cotton track pant with contrast bone piping.',
      description:
        'Straight wide-leg streetwear track pant featuring tonal elasticated waist, zip welt pockets, and contrast architectural leg piping.',
      category: catMap['track-pants'],
      price: 2999,
      discountPrice: 2499,
      images: [
        { url: '/uploads/catalog/cargo-black-detail.jpg', alt: 'Relaxed Piping Track Pant Obsidian' },
        { url: '/uploads/catalog/cargo-black.jpg', alt: 'Relaxed Piping Track Pant Fit' },
      ],
      colors: [{ name: 'Obsidian', hex: '#141414' }],
      variants: buildVariants('RFBW011', [{ name: 'Obsidian' }], ['28', '30', '32', '34', '36'], 14),
      isNewArrival: true,
      isBestSeller: true,
      isFeatured: true,
      tags: ['track-pants', 'wide-leg', 'athleisure', 'streetwear'],
      fabricAndCare: '65% Cotton / 35% Matte Technical Nylon.',
      fitType: 'Relaxed Wide Track Fit',
      sizeGuideType: 'bottoms',
      soldCount: 41,
    },
    {
      name: 'ESSENTIAL MOCK-NECK TEE // WASHED CHARCOAL',
      slug: 'essential-mock-neck-tee-washed-charcoal',
      sku: 'RF-TS-009',
      shortDescription: '240 GSM enzyme-washed tee with elevated rib collar.',
      description:
        'A staple foundation garment built with custom-knit 240 GSM organic cotton jersey. Clean boxy torso without excess length.',
      category: catMap['t-shirts'],
      price: 1599,
      discountPrice: 1199,
      images: [
        { url: '/uploads/catalog/tee-black.jpg', alt: 'Essential Mock-Neck Tee Front' },
        { url: '/uploads/catalog/tee-black-back.jpg', alt: 'Essential Mock-Neck Tee Back' },
      ],
      colors: [{ name: 'Charcoal', hex: '#2F3134' }],
      variants: [
        { size: 'S', color: 'Charcoal', sku: 'RFTS009-CHA-S', stock: 2 },
        { size: 'M', color: 'Charcoal', sku: 'RFTS009-CHA-M', stock: 5 },
        { size: 'L', color: 'Charcoal', sku: 'RFTS009-CHA-L', stock: 3 },
        { size: 'XL', color: 'Charcoal', sku: 'RFTS009-CHA-XL', stock: 1 },
      ],
      isNewArrival: false,
      isBestSeller: true,
      isFeatured: false,
      tags: ['tee', 'charcoal', 'basic'],
      fitType: 'Boxy Standard',
      sizeGuideType: 'tops',
      soldCount: 59,
    },
    {
      name: 'BOXY CAMP COLLAR WORK SHIRT // SLATE',
      slug: 'boxy-camp-collar-work-shirt-slate',
      sku: 'RF-SH-010',
      shortDescription: 'Cropped boxy utility shirt in heavy cotton poplin.',
      description:
        'Designed to layer effortlessly over boxy tees. Features straight hem with side vents and crisp top-stitching.',
      category: catMap['shirts'],
      price: 2799,
      discountPrice: 2299,
      images: [
        { url: '/uploads/catalog/shirt-olive-detail.jpg', alt: 'Boxy Camp Collar Work Shirt' },
        { url: '/uploads/catalog/shirt-olive.jpg', alt: 'Boxy Camp Collar Work Shirt Front' },
      ],
      colors: [{ name: 'Olive Slate', hex: '#5D6658' }],
      variants: buildVariants('RFSH010', [{ name: 'Olive Slate' }], ['S', 'M', 'L', 'XL'], 9),
      isNewArrival: false,
      isBestSeller: false,
      isFeatured: false,
      tags: ['shirt', 'camp-collar', 'boxy'],
      fitType: 'Boxy Cropped Fit',
      sizeGuideType: 'tops',
      soldCount: 27,
    },
    {
      name: 'ARCH 6-PANEL STRUCTURED CAP // MATTE SLATE',
      slug: 'arch-6-panel-structured-cap-matte-slate',
      sku: 'RF-CP-012',
      shortDescription: 'Upcoming headwear release in heavyweight brushed cotton twill.',
      description:
        'Unstructured low-profile 6-panel silhouette with tonal metal buckle closure. Launching soon as part of Drop 05.',
      category: catMap['caps'],
      price: 1299,
      discountPrice: 999,
      images: [
        { url: '/uploads/catalog/category-caps.jpg', alt: 'Arch 6-Panel Structured Cap Matte Slate' },
      ],
      colors: [{ name: 'Matte Slate', hex: '#2B2D30' }],
      variants: [
        { size: 'ONE SIZE', color: 'Matte Slate', sku: 'RFCP012-MS-OS', stock: 25 },
      ],
      isNewArrival: true,
      isBestSeller: false,
      isFeatured: false,
      tags: ['cap', 'headwear', 'coming-soon'],
      fabricAndCare: '100% Brushed Cotton Canvas.',
      fitType: 'Low-Profile 6-Panel',
      sizeGuideType: 'tops',
      soldCount: 0,
    },
    {
      name: 'HEAVYWEIGHT FULL SLEEVE TEE // WASHED ONYX',
      slug: 'heavyweight-full-sleeve-tee-washed-onyx',
      sku: 'RF-FS-013',
      shortDescription: 'Upcoming drop-shoulder 260 GSM long sleeve tee with ribbed cuffs.',
      description:
        'Engineered from enzyme-washed 260 GSM combed organic cotton jersey with architectural full sleeves and reinforced rib neckband. Releasing soon.',
      category: catMap['full-sleeve-t-shirts'],
      price: 1999,
      discountPrice: 1599,
      images: [
        { url: '/uploads/catalog/category-full-sleeve-tshirts.jpg', alt: 'Heavyweight Full Sleeve Tee Washed Onyx' },
      ],
      colors: [{ name: 'Washed Onyx', hex: '#1F2022' }],
      variants: buildVariants('RFFS013', [{ name: 'Washed Onyx' }], ['S', 'M', 'L', 'XL'], 15),
      isNewArrival: true,
      isBestSeller: false,
      isFeatured: false,
      tags: ['full-sleeve', 't-shirt', 'long-sleeve', 'coming-soon'],
      fabricAndCare: '100% Combed Organic Cotton 260 GSM.',
      fitType: 'Boxy Drop-Shoulder Long Sleeve',
      sizeGuideType: 'tops',
      soldCount: 0,
    },
  ];

  const products = await Product.create(productsData);

  console.log('Creating banners...');
  await Banner.insertMany([
    {
      title: 'MINIMAL AESTHETIC // OVERSHIRTS',
      subtitle: '310 GSM brushed twill overshirts layered over heavyweight tees — clean studio tailoring.',
      badgeText: 'MINIMAL STUDIO DROP',
      ctaText: 'SHOP SHIRTS',
      ctaLink: '/category/shirts',
      imageDesktop: '/uploads/catalog/hero-minimal-overshirt.jpg',
      imageMobile: '/uploads/catalog/shirt-olive.jpg',
      placement: 'hero',
      displayOrder: 1,
      isActive: true,
    },
    {
      title: 'THE OVERSIZED ARCHIVE',
      subtitle: '260 GSM drop-shoulder silhouettes and architectural graphic drops built for baggy proportions.',
      badgeText: 'OVERSIZED COLLECTION',
      ctaText: 'SHOP OVERSIZED TEES',
      ctaLink: '/category/oversized-t-shirts',
      imageDesktop: '/uploads/catalog/hero-oversized-drop.jpg',
      imageMobile: '/uploads/catalog/tee-cream.jpg',
      placement: 'hero',
      displayOrder: 2,
      isActive: true,
    },
    {
      title: 'DARK STREET // MONOLITH FORM',
      subtitle: 'Pitch-black heavyweight jersey and wide utility bottoms sculpted in dramatic shadow.',
      badgeText: 'DARK STREET FASHION',
      ctaText: 'SHOP BLACK EDIT',
      ctaLink: '/shop',
      imageDesktop: '/uploads/catalog/hero-dark-street.jpg',
      imageMobile: '/uploads/catalog/tee-black.jpg',
      placement: 'hero',
      displayOrder: 3,
      isActive: true,
    },
    {
      title: 'CONCRETE LIFESTYLE // DROP 04',
      subtitle: 'Urban utility cargos, relaxed track pants, and enzyme-washed denim in motion.',
      badgeText: 'URBAN STREETWEAR',
      ctaText: 'SHOP BOTTOM WEAR',
      ctaLink: '/category/bottom-wear',
      imageDesktop: '/uploads/catalog/hero-2.jpg',
      imageMobile: '/uploads/catalog/hero-2.jpg',
      placement: 'hero',
      displayOrder: 4,
      isActive: true,
    },
    {
      title: 'DYNAMIC BOTTOM WEAR // CARGOS, TRACKS & DENIM',
      subtitle: 'Explore Track Pants, Ripstop Cargos, and Vintage Baggy Jeans crafted for street durability.',
      badgeText: 'BOTTOM WEAR EDIT',
      ctaText: 'EXPLORE BOTTOM WEAR',
      ctaLink: '/category/bottom-wear',
      imageDesktop: '/uploads/catalog/hero-minimal-overshirt.jpg',
      imageMobile: '/uploads/catalog/cargo-black.jpg',
      placement: 'mid_banner',
      displayOrder: 1,
      isActive: true,
    },
  ]);

  console.log('Creating coupons & offers...');
  await Coupon.insertMany([
    {
      code: 'RAW10',
      description: '10% off across all REDVEIN drops (Max discount ₹600)',
      discountType: 'percentage',
      discountValue: 10,
      minOrderAmount: 999,
      maxDiscountAmount: 600,
      isActive: true,
    },
    {
      code: 'DROP500',
      description: 'Flat ₹500 off on orders above ₹3,499',
      discountType: 'flat',
      discountValue: 500,
      minOrderAmount: 3499,
      isActive: true,
    },
    {
      code: 'WELCOME15',
      description: '15% off for new members (Orders ₹1,499+)',
      discountType: 'percentage',
      discountValue: 15,
      minOrderAmount: 1499,
      maxDiscountAmount: 900,
      isActive: true,
    },
  ]);

  await Offer.insertMany([
    {
      title: 'DROP 04 LAUNCH ACCESS',
      subtitle: 'Take 10% OFF sitewide on orders ₹999+ using code RAW10 at checkout.',
      badge: 'SITEWIDE OFFER',
      discountLabel: '10% OFF',
      couponCode: 'RAW10',
      bannerImage: '/uploads/catalog/hero-2.jpg',
      linkUrl: '/shop',
      isActive: true,
    },
    {
      title: 'BUNDLE & SAVE ₹500',
      subtitle: 'Pair any Heavyweight Hoodie + Wide Cargo for flat ₹500 OFF with code DROP500.',
      badge: 'WINTER ARCHIVE',
      discountLabel: 'FLAT ₹500 OFF',
      couponCode: 'DROP500',
      bannerImage: '/uploads/catalog/hero-1.jpg',
      linkUrl: '/category/hoodies-sweatshirts',
      isActive: true,
    },
  ]);

  console.log('Creating site settings...');
  await SiteSettings.create({
    key: 'global',
    homepageSections: {
      showHero: true,
      showCategories: true,
      showNewArrivals: true,
      showOffers: true,
      showBestSellers: true,
      showEditorial: true,
      editorialTitle: 'TWO BROTHERS. ONE VISION.',
      editorialSubtitle:
        'Started by two brothers with a simple goal — making clean, heavyweight streetwear for men and women that feels good every day and lets you wear your own style.',
      editorialImage: '/redvein-brothers-story.jpg',
      editorialCtaText: 'READ OUR STORY',
      editorialCtaLink: '/about',
    },
  });

  console.log('Creating sample orders...');
  const now = Date.now();
  const sampleOrders = [
    {
      orderNumber: 'RF-261201-1042',
      user: customer1._id,
      isGuest: false,
      customerName: customer1.name,
      customerEmail: customer1.email,
      customerPhone: customer1.phone,
      shippingAddress: customer1.addresses[0],
      items: [
        {
          product: products[0]._id,
          name: products[0].name,
          slug: products[0].slug,
          image: products[0].images[0].url,
          size: 'L',
          color: 'Obsidian',
          sku: 'RFTS001-OBS-L',
          price: 1299,
          quantity: 1,
        },
        {
          product: products[2]._id,
          name: products[2].name,
          slug: products[2].slug,
          image: products[2].images[0].url,
          size: 'L',
          color: 'Washed Charcoal',
          sku: 'RFHD003-WAS-L',
          price: 3299,
          quantity: 1,
        },
      ],
      subtotal: 4598,
      discountAmount: 500,
      couponCode: 'DROP500',
      shippingFee: 0,
      totalAmount: 4098,
      paymentMethod: 'razorpay',
      paymentStatus: 'paid',
      razorpayOrderId: 'order_seed_1042',
      razorpayPaymentId: 'pay_seed_1042',
      orderStatus: 'delivered',
      trackingDetails: {
        carrier: 'BlueDart Express',
        trackingNumber: 'BD78492011',
        estimatedDelivery: new Date(now - 2 * 86400000),
        history: [
          { status: 'placed', note: 'Order placed online', timestamp: new Date(now - 6 * 86400000) },
          { status: 'confirmed', note: 'Payment verified', timestamp: new Date(now - 6 * 86400000) },
          { status: 'shipped', note: 'Dispatched from Mumbai Hub', timestamp: new Date(now - 4 * 86400000) },
          { status: 'delivered', note: 'Delivered to customer', timestamp: new Date(now - 2 * 86400000) },
        ],
      },
      createdAt: new Date(now - 6 * 86400000),
    },
    {
      orderNumber: 'RF-261205-2088',
      user: customer2._id,
      isGuest: false,
      customerName: customer2.name,
      customerEmail: customer2.email,
      customerPhone: customer2.phone,
      shippingAddress: customer2.addresses[0],
      items: [
        {
          product: products[1]._id,
          name: products[1].name,
          slug: products[1].slug,
          image: products[1].images[0].url,
          size: 'M',
          color: 'Bone Cream',
          sku: 'RFOT002-BON-M',
          price: 1599,
          quantity: 2,
        },
      ],
      subtotal: 3198,
      discountAmount: 320,
      couponCode: 'RAW10',
      shippingFee: 0,
      totalAmount: 2878,
      paymentMethod: 'razorpay',
      paymentStatus: 'paid',
      razorpayOrderId: 'order_seed_2088',
      razorpayPaymentId: 'pay_seed_2088',
      orderStatus: 'shipped',
      trackingDetails: {
        carrier: 'Delhivery Surface',
        trackingNumber: 'DLV9928371',
        estimatedDelivery: new Date(now + 2 * 86400000),
        history: [
          { status: 'placed', note: 'Order placed', timestamp: new Date(now - 3 * 86400000) },
          { status: 'packed', note: 'Packed at Lower Parel Warehouse', timestamp: new Date(now - 2 * 86400000) },
          { status: 'shipped', note: 'In transit to Bengaluru', timestamp: new Date(now - 1 * 86400000) },
        ],
      },
      createdAt: new Date(now - 3 * 86400000),
    },
    {
      orderNumber: 'RF-261208-3319',
      user: customer1._id,
      isGuest: false,
      customerName: customer1.name,
      customerEmail: customer1.email,
      customerPhone: customer1.phone,
      shippingAddress: customer1.addresses[0],
      items: [
        {
          product: products[4]._id,
          name: products[4].name,
          slug: products[4].slug,
          image: products[4].images[0].url,
          size: '32',
          color: 'Pitch Black',
          sku: 'RFBW005-PIT-32',
          price: 2899,
          quantity: 1,
        },
      ],
      subtotal: 2899,
      discountAmount: 0,
      shippingFee: 0,
      totalAmount: 2899,
      paymentMethod: 'razorpay',
      paymentStatus: 'paid',
      razorpayOrderId: 'order_seed_3319',
      razorpayPaymentId: 'pay_seed_3319',
      orderStatus: 'confirmed',
      trackingDetails: {
        carrier: 'REDVEIN Express',
        trackingNumber: 'RFTRK882101',
        estimatedDelivery: new Date(now + 4 * 86400000),
        history: [
          { status: 'placed', note: 'Prepaid Razorpay Order placed', timestamp: new Date(now - 86400000) },
          { status: 'confirmed', note: 'Payment verified & order confirmed', timestamp: new Date(now - 43200000) },
        ],
      },
      createdAt: new Date(now - 86400000),
    },
  ];
  await Order.create(sampleOrders);

  console.log('Creating sample reviews & enquiries...');
  await Review.insertMany([
    {
      product: products[0]._id,
      user: customer1._id,
      userName: customer1.name,
      rating: 5,
      title: 'Insane 240 GSM drape',
      comment: 'The collar sits tight without choking and the boxy drop fits true to streetwear sizing. Easily beats brands double the price.',
      isVerifiedBuyer: true,
      isApproved: true,
    },
    {
      product: products[0]._id,
      user: customer2._id,
      userName: customer2.name,
      rating: 5,
      title: 'Zero shrinkage after 3 washes',
      comment: 'Heavyweight cotton feels super structured. Ordered Obsidian and went back for Bone.',
      isVerifiedBuyer: true,
      isApproved: true,
    },
    {
      product: products[2]._id,
      user: customer1._id,
      userName: customer1.name,
      rating: 5,
      title: 'Heavyweight perfection',
      comment: 'That 420 GSM French terry hood holds its shape completely. Charcoal wash looks even better in person.',
      isVerifiedBuyer: true,
      isApproved: true,
    },
  ]);

  await Enquiry.insertMany([
    {
      name: 'Rohan Kapoor',
      email: 'rohan.k@example.com',
      phone: '+91 98765 11223',
      subject: 'Restock inquiry for Warm Stone Crewneck L',
      message: 'Hey team, when will Size L in the Studio Crewneck Warm Stone be restocked?',
      status: 'new',
    },
    {
      name: 'Siddharth Nair',
      email: 'sid.nair@example.com',
      phone: '+91 98222 33445',
      subject: 'Bulk studio order query',
      message: 'Looking to source 25 blank boxy tees for our creative agency merch. Do you do wholesale?',
      status: 'in_progress',
      adminNotes: 'Sent wholesale rate card on Dec 8.',
    },
  ]);

  console.log('Seed completed successfully!');
  console.log('Admin Login: admin@redvein.in / Admin@123');
  console.log('Customer Login: arjun@example.com / Customer@123');
  await mongoose.connection.close();
};

seed().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
