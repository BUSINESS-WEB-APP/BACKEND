const mongoose = require('mongoose');

const siteSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    storeName: { type: String, default: 'REDVEIN' },
    tagline: { type: String, default: 'UNISEX ARCHITECTURAL STREETWEAR & UTILITY APPAREL' },
    announcementEnabled: { type: Boolean, default: true },
    announcementText: {
      type: String,
      default: 'FREE EXPRESS SHIPPING ON ORDERS ABOVE ₹1,999 | NO RETURNS – ONLY EXCHANGE',
    },
    marqueeItems: {
      type: [String],
      default: [
        'DROP 04 // HEAVYWEIGHT 240GSM TEES',
        'ENGINEERED IN INDIA',
        'LIMITED BATCH STREETWEAR',
        'NO RETURNS – ONLY EXCHANGE',
        'EXPRESS DISPATCH IN 24HRS',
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
      headline: { type: String, default: 'NO RETURNS – ONLY EXCHANGE' },
      shortNotice: {
        type: String,
        default:
          'All sales are final. Returns are not accepted. Exchanges are available subject to our exchange policy.',
      },
      eligibilityWindowDays: { type: Number, default: 7 },
      conditions: {
        type: String,
        default:
          'Garments must be unworn, unwashed, unstained, and returned with all original hang-tags and packaging intact. Size exchanges are subject to inventory availability.',
      },
      instructions: {
        type: String,
        default:
          'To request an exchange, open My Account > Order History within 7 days of delivery and select "Request Exchange", or reach out to support@redvein.in with your Order Number.',
      },
      nonExchangeableNote: {
        type: String,
        default:
          'Archive clearance pieces, accessories, and items damaged after delivery are not eligible for exchange unless defective on arrival.',
      },
    },
    contactInfo: {
      email: { type: String, default: 'support@redvein.in' },
      phone: { type: String, default: '+91 98200 44120' },
      address: { type: String, default: 'Unit 14, Lower Parel Creative District, Mumbai 400013, India' },
      hours: { type: String, default: 'Mon – Sat, 10:00 AM – 7:00 PM IST' },
      instagram: { type: String, default: 'https://instagram.com/redvein.archive' },
      facebook: { type: String, default: 'https://facebook.com/redvein.archive' },
      youtube: { type: String, default: 'https://youtube.com/@redvein' },
      whatsapp: { type: String, default: 'https://wa.me/919820044120' },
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
          'REDVEIN respects your privacy and is committed to protecting your personal data.\n\n1. Information We Collect: We collect your name, email address, phone number, shipping address, and order history solely to process orders, provide tracking updates, and improve your shopping experience.\n\n2. Payment Security: Online payments are processed securely via Razorpay using PCI-DSS compliant encryption. We never store your card, UPI, or banking credentials on our servers.\n\n3. Cookies & Storage: We use essential browser storage for your shopping bag and authentication state.\n\n4. Contact: For data deletion or privacy requests, email support@redvein.in.',
      },
      termsConditions: {
        type: String,
        default:
          'Welcome to REDVEIN. By accessing or purchasing from our platform, you agree to the following terms:\n\n1. Products & Pricing: All prices are listed in INR (₹) inclusive of applicable taxes unless stated otherwise.\n\n2. Payment Terms: Cash on Delivery (COD) is not available. All orders must be prepaid online via Razorpay (UPI, Cards, Netbanking, Wallets).\n\n3. No Returns – Only Exchange: All sales are final. Returns and monetary refunds for change of mind are not accepted; size exchanges are available subject to our Exchange Policy.\n\n4. Intellectual Property: All REDVEIN designs, graphics, logos, and photography are proprietary.',
      },
      returnRefundPolicy: {
        type: String,
        default:
          'NO RETURNS – ONLY EXCHANGE\n\nAll sales are final. Returns are not accepted. Exchanges are available subject to our exchange policy.\n\n1. Exchange Eligibility: Size exchanges may be requested within 7 days of delivery provided items are unworn, unwashed, and retain original tags and packaging.\n\n2. Defective / Wrong Item: If you receive a damaged or incorrect garment, report it within 48 hours of delivery with unboxing photos for a priority replacement.\n\n3. Non-Exchangeable Items: Final-sale clearance drops are not eligible for exchange.',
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
