const mongoose = require('mongoose');

const syncErrorSchema = new mongoose.Schema(
  {
    scope: { type: String, default: 'all' },
    message: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const googleSheetSyncStateSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    spreadsheetId: { type: String, default: '' },
    status: {
      type: String,
      enum: ['unconfigured', 'connected', 'syncing', 'error'],
      default: 'unconfigured',
    },
    lastSyncAt: { type: Date, default: null },
    lastAttemptAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    recentErrors: { type: [syncErrorSchema], default: [] },
    tabCounts: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

module.exports = mongoose.model('GoogleSheetSyncState', googleSheetSyncStateSchema);
