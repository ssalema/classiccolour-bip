import { Counter } from '../models/Counter.js';
import { escapeRegex } from '../utils/query.js';
import { financialYear } from '../utils/timezone.js';

/**
 * Sequential numbers per financial year, e.g. "CC/26-27/0001". The counter moves inside the
 * caller's transaction, so a failed save leaves no gap and two saves never share a number.
 */
const counterKey = (prefix, fyLabel) => `seq:${prefix}:${fyLabel}`;

const formatNumber = (prefix, fyLabel, seq, digits) => `${prefix}/${fyLabel}/${String(seq).padStart(digits, '0')}`;

/** The sequence part of a formatted number: 12 for "CC/26-27/0012"; null if it has none. */
export function sequenceOf(number) {
  const digits = /\/(\d+)$/.exec(String(number ?? ''))?.[1];
  return digits ? Number(digits) : null;
}

export function numberContext({ prefix, digits, fyStartMonth }, date) {
  const fy = financialYear(date, fyStartMonth);
  return { prefix, digits, fy, key: counterKey(prefix, fy.label) };
}

export async function allocateNumber(context, session) {
  const counter = await Counter.findOneAndUpdate(
    { _id: context.key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  ).lean();
  return formatNumber(context.prefix, context.fy.label, counter.seq, context.digits);
}

/** Preview of the next number (not reserved). */
export async function peekNumber(context) {
  const counter = await Counter.findById(context.key).lean();
  return formatNumber(context.prefix, context.fy.label, (counter?.seq ?? 0) + 1, context.digits);
}

/** Highest sequence already used for this prefix and year, read from the documents themselves. */
async function highestUsed(Model, field, context) {
  const pattern = new RegExp(`^${escapeRegex(`${context.prefix}/${context.fy.label}/`)}(\\d+)$`);
  const docs = await Model.find({ [field]: pattern }).select(field).lean();
  return docs.reduce((max, doc) => Math.max(max, Number(pattern.exec(doc[field])?.[1] ?? 0)), 0);
}

/** Raises the counter to at least the highest number in use (after an import or a collision). */
export async function resyncCounter(Model, field, context) {
  const highest = await highestUsed(Model, field, context);
  await Counter.updateOne({ _id: context.key }, { $max: { seq: highest } }, { upsert: true });
}

/** Lets numbering continue from a paper book: the next number becomes `nextSeq` (never lowered). */
export async function raiseCounterTo(context, nextSeq) {
  await Counter.updateOne({ _id: context.key }, { $max: { seq: Math.max(0, nextSeq - 1) } }, { upsert: true });
}

export async function currentSequence(context) {
  const counter = await Counter.findById(context.key).lean();
  return counter?.seq ?? 0;
}
