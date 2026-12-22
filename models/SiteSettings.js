const mongoose = require('mongoose');

const siteSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    storeName: { type: String, default: 'REDVEIN' },
    tagline: { type: String, default: 'UNISEX ARCHITECTURAL STREETWEAR & UTILITY APPAREL' },
    announcementEnabled: { type: Boolean, default: true },
    announcementText: {
      type: String,
      default: 'Free Express Shipping on orders above ₹1,999  •  Easy 7-Day Size Exchange',
    },
    marqueeItems: {
      type: [String],
      default: [
        '240–420 GSM Heavyweight Cotton',
        'Made for Men & Women',
        'Fresh Streetwear Drops',
        'Easy 7-Day Size Exchange',
        'Dispatched Within 24 Hours',
      ],
    },
    trustBadges: {
      type: [
        {
          icon: { type: String, default: 'truck' },
          title: { type: String, default: '' },
          desc: { type: String, default: '' },
        },
      ],
      default: [
        {
          icon: 'truck',
          title: '24-Hour Dispatch',
          desc: 'Free express shipping on orders ₹1,999+',
        },
        {
          icon: 'shield',
          title: 'Safe Online Payment',
          desc: 'Pay using UPI, cards & netbanking via Razorpay',
        },
        {
          icon: 'refresh',
          title: '7-Day Size Exchange',
          desc: 'Easy size exchange within 7 days of delivery',
        },
        {
          icon: 'zap',
          title: '240–420 GSM Cotton',
          desc: 'Thick, soft cotton fabric made to last',
        },
      ],
    },
    homepageSections: {
      showHero: { type: Boolean, default: true },
      showCategories: { type: Boolean, default: true },
      showNewArrivals: { type: Boolean, default: true },
      showOffers: { type: Boolean, default: true },
      showBestSellers: { type: Boolean, default: true },
      showMidBanner: { type: Boolean, default: true },
      showEditorial: { type: Boolean, default: true },
      showUnisex: { type: Boolean, default: false },
      editorialTitle: { type: String, default: 'TWO BROTHERS. ONE VISION.' },
      editorialSubtitle: {
        type: String,
        default:
          'Started by two brothers with a simple goal — making clean, heavyweight streetwear for men and women that feels good every day and lets you wear your own style.',
      },
      editorialImage: { type: String, default: '/redvein-brothers-duo.jpg' },
      editorialCtaText: { type: String, default: 'READ OUR STORY' },
      editorialCtaLink: { type: String, default: '/about' },
    },
    shippingConfig: {
      freeShippingThreshold: { type: Number, default: 1999 },
      standardShippingFee: { type: Number, default: 99 },
      taxRatePercent: { type: Number, default: 0 },
    },
    paymentConfig: {
      razorpayEnabled: { type: Boolean, default: true },
      codEnabled: { type: Boolean, default: false },
      codMaxAmount: { type: Number, default: 0 },
    },
    exchangePolicy: {
      headline: { type: String, default: '7-DAY SIZE EXCHANGE POLICY' },
      shortNotice: {
        type: String,
        default:
          'We do not accept returns, but you can easily exchange your size within 7 days of delivery.',
      },
      eligibilityWindowDays: { type: Number, default: 7 },
      conditions: {
        type: String,
        default:
          'Items must be unused, unwashed, and sent back with all original tags and packaging. Size exchanges depend on stock availability.',
      },
      instructions: {
        type: String,
        default:
          'To exchange a size within 7 days of delivery, go to My Account → Order History and click "Request Exchange", or email redvein.co@gmail.com with your Order Number.',
      },
      nonExchangeableNote: {
        type: String,
        default:
          'Clearance items, accessories, and clothes used or damaged after delivery cannot be exchanged unless damaged when delivered.',
      },
    },
    contactInfo: {
      email: { type: String, default: 'redvein.co@gmail.com' },
      phone: { type: String, default: '+91 9677493165' },
      address: { type: String, default: 'Pudukkottai, Tamil Nadu, India' },
      hours: { type: String, default: '' },
      instagram: { type: String, default: 'https://instagram.com/redvein.archive' },
      facebook: { type: String, default: 'https://facebook.com/redvein.archive' },
      youtube: { type: String, default: 'https://youtube.com/@redvein' },
      whatsapp: { type: String, default: 'https://wa.me/919677493165' },
    },
    seoDefaults: {
      title: { type: String, default: 'REDVEIN | Unisex Streetwear, Oversized Tees & Utility Apparel' },
      description: {
        type: String,
        default:
          'Shop REDVEIN heavyweight oversized tees, boxy hoodies, structured shirts & utility cargos for men and women. Engineered unisex streetwear with express shipping across India.',
      },
    },
    pages: {
      aboutContent: {
        type: String,
        default:
          "REDVEIN was founded in 2024 with a singular obsession: redefining streetwear for men and women through architectural silhouettes, heavyweight custom-milled fabrics, and zero compromise on construction.\n\nEvery garment starts at the yarn level — 240 GSM combed cotton jerseys for our signature oversized tees, 420 GSM French terry for our boxy hoodies, and ripstop weaves for our cargo silhouettes. We produce in small, numbered drops to eliminate deadstock and preserve exclusivity.",
      },
      privacyPolicy: {
        type: String,
        default:
          'REDVEIN respects your privacy and keeps your personal details safe.\n\n1. Details We Collect: We collect your name, email address, phone number, delivery address, and order history only to deliver your orders, send tracking updates, and help you with support.\n\n2. Safe Payments: Online payments go through Razorpay with secure encryption. We never save your card, UPI, or bank details on our servers.\n\n3. Cookies: We only use basic browser storage to remember your bag items and login session.\n\n4. Contact: For any privacy request, email us at redvein.co@gmail.com.',
      },
      termsConditions: {
        type: String,
        default:
          'Welcome to REDVEIN. By using or ordering from our website, you agree to these terms:\n\n1. Prices: All prices are shown in INR (₹) and include taxes unless mentioned otherwise.\n\n2. Payments: Cash on Delivery (COD) is not available. All orders are paid online through Razorpay (UPI, Cards, Netbanking, and Wallets).\n\n3. Size Exchange Only: Returns and refunds are not available, but you can easily exchange sizes within 7 days of delivery.\n\n4. Brand Content: All REDVEIN photos, designs, and logos belong to REDVEIN.',
      },
      returnRefundPolicy: {
        type: String,
        default:
          '7-DAY SIZE EXCHANGE POLICY\n\nWe do not offer returns or refunds, but you can easily exchange your size within 7 days of delivery.\n\n1. Who Can Exchange: Items must be unused, unwashed, and have original tags and packaging intact.\n\n2. Damaged or Wrong Item: If you received a damaged or wrong product, message us within 48 hours of delivery with unboxing photos for a quick replacement.\n\n3. Items Not Eligible: Clearance items and used clothes cannot be exchanged.',
      },
    },
    sizeGuides: {
      tops: {
        label: { type: String, default: 'Tops / Tees / Shirts' },
        note: {
          type: String,
          default: 'Garment measurements in inches. Fits are intentionally boxy/oversized — take your true size.',
        },
        headers: {
          type: [String],
          default: ['Size', 'Chest (in)', 'Length (in)', 'Shoulder (in)'],
        },
        rows: {
          type: [[String]],
          default: [
            ['S', '42"', '27.5"', '20.5"'],
            ['M', '44"', '28.5"', '21.5"'],
            ['L', '46"', '29.5"', '22.5"'],
            ['XL', '48"', '30.5"', '23.5"'],
            ['XXL', '50"', '31.5"', '24.5"'],
          ],
        },
      },
      hoodies: {
        label: { type: String, default: 'Hoodies & Sweatshirts' },
        note: {
          type: String,
          default: 'Garment measurements in inches. Heavyweight boxy fit — take your true size.',
        },
        headers: {
          type: [String],
          default: ['Size', 'Chest (in)', 'Length (in)', 'Sleeve (in)'],
        },
        rows: {
          type: [[String]],
          default: [
            ['S', '45"', '26.5"', '23.0"'],
            ['M', '47"', '27.5"', '23.5"'],
            ['L', '49"', '28.5"', '24.0"'],
            ['XL', '52"', '29.5"', '24.5"'],
          ],
        },
      },
      bottoms: {
        label: { type: String, default: 'Bottom Wear / Cargos' },
        note: {
          type: String,
          default: 'Garment measurements in inches. Relaxed wide-leg utility silhouette.',
        },
        headers: {
          type: [String],
          default: ['Size', 'Waist (in)', 'Inseam (in)', 'Leg Opening (in)'],
        },
        rows: {
          type: [[String]],
          default: [
            ['28', '29"', '30.5"', '9.5"'],
            ['30', '31"', '31.0"', '9.8"'],
            ['32', '33"', '31.5"', '10.2"'],
            ['34', '35"', '32.0"', '10.5"'],
            ['36', '37"', '32.0"', '10.8"'],
          ],
        },
      },
      accessories: {
        label: { type: String, default: 'Caps & Accessories' },
        note: {
          type: String,
          default: 'One size fits most with adjustable back closure. Measurements in inches.',
        },
        headers: {
          type: [String],
          default: ['Size', 'Head Circumference (in)', 'Closure / Fit'],
        },
        rows: {
          type: [[String]],
          default: [['Free Size', '21.5" – 23.5"', 'Adjustable Strap']],
        },
      },
    },
    chatbotConfig: {
      enabled: { type: Boolean, default: true },
      botName: { type: String, default: 'REDVEIN CONCIERGE' },
      welcomeMessage: {
        type: String,
        default:
          'Welcome to REDVEIN. Ask me about heavyweight drops, sizing, order tracking, active coupons, or store policies.',
      },
      quickPrompts: {
        type: [String],
        default: [
          'Best Sellers',
          'New Drops',
          'Track My Order',
          'Exchange Policy',
          'Size Guide',
          'Active Coupons',
          'Talk to Support',
        ],
      },
      customFaqs: {
        type: [
          {
            question: { type: String, required: true, trim: true },
            keywords: { type: [String], default: [] },
            answer: { type: String, required: true },
            isActive: { type: Boolean, default: true },
          },
        ],
        default: [
          {
            question: 'What GSM fabric do REDVEIN tees and hoodies use?',
            keywords: ['gsm', 'fabric', 'cotton', 'quality', 'material', 'heavyweight'],
            answer:
              'Our oversized tees are cut from custom-milled 240 GSM combed organic cotton, and our boxy hoodies use 420 GSM French terry for structured drape.',
            isActive: true,
          },
          {
            question: 'How long does shipping take?',
            keywords: ['delivery time', 'how long', 'dispatch', 'shipping time', 'days'],
            answer:
              'Orders are dispatched within 24 hours via REDVEIN Express. Metro cities typically receive delivery in 2–4 business days; other locations in 4–6 business days.',
            isActive: true,
          },
        ],
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SiteSettings', siteSettingsSchema);
