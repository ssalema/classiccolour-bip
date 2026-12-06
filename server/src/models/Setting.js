import mongoose from 'mongoose';
import { MAX_CONTACT_NUMBERS, SETTINGS_KEY } from '../constants/index.js';
import { assetSchema } from './shared.js';

const billingSchema = new mongoose.Schema(
  {
    prefix: { type: String, trim: true, uppercase: true, maxlength: 6, default: 'CC' },
    sequenceDigits: { type: Number, min: 3, max: 6, default: 4 },
    // 4 = April: the Indian financial year (1 April – 31 March).
    fyStartMonth: { type: Number, min: 1, max: 12, default: 4 },
    footerMessage: { type: String, trim: true, maxlength: 200, default: 'Goods once sold will not be taken back.' },
    terms: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { _id: false },
);

const printSchema = new mongoose.Schema(
  {
    showLogo: { type: Boolean, default: true },
    showTagline: { type: Boolean, default: true },
    showAddress: { type: Boolean, default: true },
    showContact: { type: Boolean, default: true },
    showGstin: { type: Boolean, default: true },
    showPaymentDetails: { type: Boolean, default: true },
    showAmountInWords: { type: Boolean, default: true },
    showSignature: { type: Boolean, default: true },
    signatureLabel: { type: String, trim: true, maxlength: 60, default: 'Authorised Signatory' },
  },
  { _id: false },
);

/** Singleton document holding business-wide configuration. */
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, default: SETTINGS_KEY, unique: true },
    siteName: { type: String, trim: true, maxlength: 120, default: 'Classic Colour' },
    tagline: { type: String, trim: true, maxlength: 160, default: '' },
    // Business phone numbers in display order; all of them print on bills.
    contactNumbers: {
      type: [{ type: String, trim: true, maxlength: 40 }],
      default: [],
      validate: { validator: (v) => v.length <= MAX_CONTACT_NUMBERS, message: `At most ${MAX_CONTACT_NUMBERS} contact numbers` },
    },
    // Legacy single fields, read only to fill contactNumbers for documents saved before it existed.
    contactNumber: { type: String, trim: true, maxlength: 40 },
    alternateNumber: { type: String, trim: true, maxlength: 40 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
    address: { type: String, trim: true, maxlength: 500, default: '' },
    // Shown on bills as business information only; never used to calculate tax.
    gstin: { type: String, trim: true, uppercase: true, maxlength: 15, default: '' },
    logo: { type: assetSchema, default: () => ({}) },
    favicon: { type: assetSchema, default: () => ({}) },
    billing: { type: billingSchema, default: () => ({}) },
    print: { type: printSchema, default: () => ({}) },
  },
  { timestamps: true, versionKey: false },
);

settingSchema.statics.getSingleton = async function getSingleton() {
  return this.findOneAndUpdate(
    { key: SETTINGS_KEY },
    { $setOnInsert: { key: SETTINGS_KEY } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
};

export const Setting = mongoose.model('Setting', settingSchema);
