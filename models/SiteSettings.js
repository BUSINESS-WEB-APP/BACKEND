const mongoose = require('mongoose');

const siteSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    storeName: { type: String, default: 'REDVEIN' },
    tagline: { type: String, default: 'UNISEX ARCHITECTURAL STREETWEAR & UTILITY APPAREL' },
    announcementEnabled: { type: Boolean, default: true },
    announcementText: {
      type: String,
      default: 'Complimentary Express Shipping on Orders Above ₹1,999  •  7-Day Size Exchange Policy',
    },
    marqueeItems: {
      type: [String],
      default: [
        '240–420 GSM Heavyweight Combed Cotton',
        'Architectural Cuts for Men & Women',
        'Limited-Batch Streetwear Drops',
        '7-Day Hassle-Free Size Exchanges',
        'Dispatched Within 24 Hours Across India',
      ],
    },
    homepageSections: {
      showHero: { type: Boolean, default: true },
      showCategories: { type: Boolean, default: true },
      showNewArrivals: { type: Boolean, default: true },
      showOffers: { type: Boolean, default: true },
      showBestSellers: { type: Boolean, default: true },
      showEditorial: { type: Boolean, default: true },
      editorialTitle: { type: String, default: 'BUILT FOR THE CONCRETE ARCHIVE' },
      editorialSubtitle: {
        type: String,
        default:
          'Cut from custom-milled 240–420 GSM organic cottons, garment-washed for lived-in structure and architectural drape.',
      },
      editorialImage: { type: String, default: '/uploads/catalog/hero-2.jpg' },
      editorialCtaText: { type: String, default: 'EXPLORE THE ARCHIVE' },
      editorialCtaLink: { type: String, default: '/shop' },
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
          'Every piece is crafted in limited batches. Returns are not accepted; complimentary size exchanges are available within 7 days of delivery.',
      },
      eligibilityWindowDays: { type: Number, default: 7 },
      conditions: {
        type: String,
        default:
          'Garments must be unworn, unwashed, and returned with all original hang-tags and packaging intact. Size exchanges are fulfilled based on current stock availability.',
      },
      instructions: {
        type: String,
        default:
          'To request an exchange within 7 days of delivery, visit My Account → Order History and select "Request Exchange", or email redvein.co@gmail.com with your Order Number.',
      },
      nonExchangeableNote: {
        type: String,
        default:
          'Archive clearance pieces, accessories, and garments showing signs of wear after delivery are ineligible for exchange unless defective upon arrival.',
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
          'REDVEIN respects your privacy and is committed to protecting your personal data.\n\n1. Information We Collect: We collect your name, email address, phone number, shipping address, and order history solely to fulfill orders, share tracking updates, and enhance your shopping experience.\n\n2. Payment Security: Online transactions are processed securely via Razorpay using PCI-DSS compliant encryption. We never store your card, UPI, or banking credentials on our servers.\n\n3. Cookies & Storage: Essential browser storage is used solely for your shopping bag and account session.\n\n4. Contact: For data deletion or privacy requests, please write to redvein.co@gmail.com.',
      },
      termsConditions: {
        type: String,
        default:
          'Welcome to REDVEIN. By accessing or purchasing from our store, you agree to the following terms:\n\n1. Products & Pricing: All prices are listed in INR (₹) inclusive of applicable taxes unless stated otherwise.\n\n2. Payment Terms: Cash on Delivery (COD) is not available. All orders are prepaid online via Razorpay (UPI, Cards, Netbanking, and Wallets).\n\n3. 7-Day Size Exchange Policy: Every piece is crafted in small batches; returns and monetary refunds are not accepted, while size exchanges are available within 7 days of delivery.\n\n4. Intellectual Property: All REDVEIN designs, graphics, logos, and photography remain proprietary to REDVEIN.',
      },
      returnRefundPolicy: {
        type: String,
        default:
          '7-DAY SIZE EXCHANGE POLICY\n\nEvery REDVEIN piece is produced in limited batches. Returns are not accepted; complimentary size exchanges are available subject to our policy below.\n\n1. Exchange Eligibility: Size exchanges may be requested within 7 days of delivery provided items are unworn, unwashed, and retain original hang-tags and packaging.\n\n2. Defective or Incorrect Item: If you receive a damaged or incorrect garment, please report it within 48 hours of delivery with unboxing photos for a priority replacement.\n\n3. Non-Exchangeable Items: Final-sale clearance drops and worn garments are ineligible for exchange.',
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
