import { Setting } from '../../models/Setting.js';
import { Bill } from '../../models/Bill.js';
import { env } from '../../config/env.js';
import { SETTINGS_KEY } from '../../constants/index.js';
import { assertStorageEnabled, destroyImage, uploadImage } from '../../utils/cloudinaryAssets.js';
import { currentSequence, numberContext, peekNumber, raiseCounterTo } from '../../services/numbering.js';
import { audit } from '../../services/audit.js';

const PUBLIC_FIELDS = ['siteName', 'tagline', 'logo', 'favicon', 'updatedAt'];
const PRIVATE_FIELDS = [
  'siteName', 'tagline', 'contactNumbers', 'email', 'address', 'gstin',
  'logo', 'favicon', 'billing', 'print', 'updatedAt',
];

const imageUrl = (asset) => ({ url: asset?.url ?? '' });

function pick(doc, fields) {
  const obj = doc?.toObject ? doc.toObject() : (doc ?? {});
  return Object.fromEntries(fields.map((k) => [k, k === 'logo' || k === 'favicon' ? imageUrl(obj[k]) : obj[k]]));
}

/** Settings are read on every bill save and app load, so keep them in memory. The TTL covers other instances. */
const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { promise, expiresAt }

function remember(doc) {
  cache = { promise: Promise.resolve(doc), expiresAt: Date.now() + CACHE_TTL_MS };
  return doc;
}

/** Documents saved before contactNumbers existed keep their numbers in contactNumber / alternateNumber. */
function withContactNumbers(doc) {
  const { contactNumber, alternateNumber, ...rest } = doc;
  const numbers = doc.contactNumbers?.length ? doc.contactNumbers : [contactNumber, alternateNumber].filter(Boolean);
  return { ...rest, contactNumbers: numbers };
}

/** The full settings document (lean), with schema defaults filled in. */
export function getSettingsDoc() {
  if (cache && cache.expiresAt > Date.now()) return cache.promise;
  const promise = Setting.findOne({ key: SETTINGS_KEY })
    .lean()
    .then(async (doc) => withContactNumbers(doc ? Setting.hydrate(doc).toObject() : (await Setting.getSingleton()).toObject()));
  cache = { promise, expiresAt: Date.now() + CACHE_TTL_MS };
  promise.catch(() => cache?.promise === promise && (cache = null));
  return promise;
}

/** Bill numbering settings in the shape numbering.js expects. */
export async function billNumbering() {
  const { billing } = await getSettingsDoc();
  return { prefix: billing.prefix || 'CC', digits: billing.sequenceDigits || 4, fyStartMonth: billing.fyStartMonth || 4 };
}

export async function getPublicSettings() {
  return pick(await getSettingsDoc(), PUBLIC_FIELDS);
}

async function numberingPreview() {
  const numbering = await billNumbering();
  const context = numberContext(numbering, new Date());
  return {
    financialYear: context.fy.label,
    fyFrom: context.fy.from,
    fyTo: context.fy.to,
    nextBillNo: await peekNumber(context),
    billsThisYear: await currentSequence(context),
  };
}

export async function getSettings() {
  const doc = await getSettingsDoc();
  return { ...pick(doc, PRIVATE_FIELDS), numbering: await numberingPreview() };
}

/** Nested sections are written field by field, so saves from two tabs that changed different fields both stick. */
function toSetPaths(body) {
  const set = {};
  for (const [key, value] of Object.entries(body)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [sub, subValue] of Object.entries(value)) {
        if (subValue !== undefined) set[`${key}.${sub}`] = subValue;
      }
    } else if (value !== undefined) {
      set[key] = value;
    }
  }
  return set;
}

export async function updateSettings(body, ctx) {
  const { nextNumber, ...billing } = body.billing ?? {};
  const update = toSetPaths({ ...body, billing });
  await Setting.getSingleton();
  // Once the list is saved, the legacy single fields are dropped so they cannot reappear.
  const unset = 'contactNumbers' in update ? { $unset: { contactNumber: 1, alternateNumber: 1 } } : {};
  const doc = await Setting.findOneAndUpdate({ key: SETTINGS_KEY }, { $set: update, ...unset }, { returnDocument: 'after', runValidators: true });
  remember(withContactNumbers(doc.toObject()));

  if (nextNumber) {
    const context = numberContext(await billNumbering(), new Date());
    // A higher number than any bill already saved this year; never lowered, so numbers stay unique.
    await raiseCounterTo(context, nextNumber);
  }

  await audit(ctx, {
    action: 'settings.update',
    entity: 'Setting',
    entityId: doc._id,
    label: 'Settings',
    summary: `Updated ${Object.keys(update).concat(nextNumber ? ['billing.nextNumber'] : []).join(', ')}`,
  });
  return getSettings();
}

/** Atomic swap: the image deleted is the one actually replaced, even when two saves overlap. */
async function swapAsset(asset, value) {
  const before = await Setting.findOneAndUpdate(
    { key: SETTINGS_KEY },
    { $set: { [asset]: value } },
    { upsert: true, returnDocument: 'before', setDefaultsOnInsert: true },
  ).lean();
  await destroyImage(before?.[asset]?.publicId);
  cache = null;
  return getSettings();
}

const TRANSFORMS = {
  // Keep logos crisp for print while capping size; favicons are small squares.
  logo: [{ width: 900, height: 400, crop: 'limit' }, { quality: 'auto', fetch_format: 'png' }],
  favicon: [{ width: 256, height: 256, crop: 'pad', background: 'transparent' }, { fetch_format: 'png' }],
};

export async function uploadAsset(asset, file, ctx) {
  assertStorageEnabled();
  const result = await uploadImage(file.buffer, { folder: `${env.CLOUDINARY_FOLDER}/branding`, transformation: TRANSFORMS[asset] });
  const data = await swapAsset(asset, { url: result.secure_url, publicId: result.public_id });
  await audit(ctx, { action: 'settings.asset', entity: 'Setting', label: 'Settings', summary: `Uploaded ${asset}` });
  return data;
}

export async function removeAsset(asset, ctx) {
  const data = await swapAsset(asset, { url: '', publicId: '' });
  await audit(ctx, { action: 'settings.asset', entity: 'Setting', label: 'Settings', summary: `Removed ${asset}` });
  return data;
}

/** True once any bill exists, so the panel can warn before the numbering format is changed. */
export const hasBills = () => Bill.exists({}).then(Boolean);
