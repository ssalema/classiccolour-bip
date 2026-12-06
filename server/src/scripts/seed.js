/**
 * Local sample data, for development and demos only.
 *
 *   NODE_ENV=development npm run seed            Seeds an empty database.
 *   NODE_ENV=development npm run seed -- --reset Wipes business data first (users are kept).
 *
 * Accounts: if no user exists yet, it creates owner / cashier / storekeeper logins with RANDOM
 * passwords, printed once in this terminal. No known or default password exists anywhere. For a
 * real deployment use `npm run admin:create` instead and never run this script there.
 *
 * Every record goes through the same services the API uses, so stock, ledgers, numbering, price
 * history and audit logs are as consistent as real data.
 */
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { Setting } from '../models/Setting.js';
import { Bill } from '../models/Bill.js';
import { Product } from '../models/Product.js';
import { Purchase } from '../models/Purchase.js';
import { SETTINGS_KEY } from '../constants/index.js';
import { createBillSchema, billPaymentSchema, cancelBillSchema } from '../modules/bills/bill.validation.js';
import { createProductSchema, adjustStockSchema } from '../modules/products/product.validation.js';
import { companySchema, companyPaymentSchema } from '../modules/companies/company.validation.js';
import { createPurchaseSchema } from '../modules/purchases/purchase.validation.js';
import { receivePaymentSchema } from '../modules/customers/customer.validation.js';
import * as bills from '../modules/bills/bill.service.js';
import * as products from '../modules/products/product.service.js';
import * as companies from '../modules/companies/company.service.js';
import * as purchases from '../modules/purchases/purchase.service.js';
import * as customers from '../modules/customers/customer.service.js';

const RESET = process.argv.includes('--reset');
const DAY = 24 * 60 * 60 * 1000;

// Deterministic randomness: the same sample set on every run.
let state = 20261205;
const rand = () => {
  state = (state * 1103515245 + 12345) % 2 ** 31;
  return state / 2 ** 31;
};
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (min, max) => min + Math.floor(rand() * (max - min + 1));
const daysAgo = (n, hour = 11) => {
  const d = new Date(Date.now() - n * DAY);
  d.setHours(hour, between(0, 59), 0, 0);
  return d;
};

/** Strong random password: letters and digits, always at least one of each. */
const randomPassword = () => `${crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x')}${between(10, 99)}`;

const ctxFor = (user) => ({ user: { id: user._id, username: user.username, name: user.fullName || user.username }, ip: 'seed' });

async function ensureUsers() {
  if (await User.exists({})) {
    const owner = await User.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
    if (!owner) throw new Error('Users exist but none is active. Fix that with "npm run admin:reset-password" first.');
    console.log(`ℹ️  Users already exist; seeding as "${owner.username}". No passwords were changed.`);
    return owner;
  }
  const accounts = [
    { username: 'owner', email: 'owner@example.com', fullName: 'Shop Owner' },
    { username: 'cashier', email: 'cashier@example.com', fullName: 'Counter Cashier' },
    { username: 'store', email: 'store@example.com', fullName: 'Store Keeper' },
  ];
  console.log('\n🔐 Local accounts (shown once, copy them now):');
  let owner;
  for (const a of accounts) {
    const password = randomPassword();
    const user = await User.create({ ...a, password });
    owner ??= user.toObject();
    console.log(`   ${a.email.padEnd(22)} ${password}`);
  }
  console.log('');
  return owner;
}

async function resetBusinessData() {
  const keep = new Set(['users', 'refreshtokens', 'ratelimits', 'settings']);
  for (const [name, collection] of Object.entries(mongoose.connection.collections)) {
    if (!keep.has(name)) await collection.deleteMany({});
  }
  console.log('🧹 Business data removed (users and settings kept).');
}

const COMPANIES = [
  { name: 'Asian Paints Distributor', contactPerson: 'Rakesh Shah', phone: '9820011001', address: 'Bhiwandi Warehouse, Thane', gstin: '27AABCA1234B1Z5' },
  { name: 'Berger Paints Depot', contactPerson: 'Suresh Nair', phone: '9820011002', address: 'Turbhe MIDC, Navi Mumbai', gstin: '27AABCB2345C1Z6' },
  { name: 'Nerolac Stockist', contactPerson: 'Imran Khan', phone: '9820011003', address: 'Andheri East, Mumbai', gstin: '' },
  { name: 'Hardware & Tools Traders', contactPerson: 'Mahesh Patel', phone: '9820011004', address: 'Lohar Chawl, Mumbai', gstin: '' },
];

// [name, unit, purchasePrice, sellingPrice, lowStockThreshold, supplier index, purchase qty]
const PRODUCTS = [
  ['Royal Interior Emulsion – White', 'L', 310, 395, 20, 0, 120],
  ['Apex Exterior Emulsion – White', 'L', 290, 370, 20, 0, 100],
  ['Tractor Emulsion – Off White', 'L', 165, 210, 20, 0, 140],
  ['Exterior Wall Primer', 'L', 140, 185, 15, 1, 90],
  ['Interior Wall Primer', 'L', 120, 160, 15, 1, 90],
  ['Satin Enamel – Black', 'L', 260, 330, 8, 1, 40],
  ['Satin Enamel – Bus Green', 'L', 270, 345, 8, 1, 30],
  ['Wood Primer – Pink', 'L', 180, 230, 6, 2, 30],
  ['Synthetic Distemper – White', 'KG', 55, 75, 25, 2, 160],
  ['Acrylic Wall Putty', 'KG', 22, 32, 100, 2, 600],
  ['Damp Proof Coating', 'L', 240, 310, 10, 2, 40],
  ['Paint Thinner', 'L', 85, 120, 10, 3, 60],
  ['Paint Brush 4"', 'PCS', 70, 110, 10, 3, 50],
  ['Paint Roller 9"', 'PCS', 120, 180, 6, 3, 30],
  ['Masking Tape 1"', 'PCS', 25, 40, 20, 3, 120],
  ['Sandpaper Sheet No. 120', 'PCS', 8, 15, 50, 3, 300],
];

const CUSTOMERS = [
  ['Ramesh Kulkarni', '9876500001', 'Dadar West'],
  ['Sunita Deshmukh', '9876500002', 'Parel'],
  ['Vikram Contractors', '9876500003', 'Worli Naka'],
  ['Anil Painting Works', '9876500004', 'Lower Parel'],
  ['Meena Joshi', '9876500005', 'Prabhadevi'],
  ['Farhan Sheikh', '9876500006', 'Mahim'],
  ['Kavita Rao', '9876500007', 'Matunga'],
  ['Sai Interiors', '9876500008', 'Sion'],
  ['Prakash Jadhav', '9876500009', 'Wadala'],
  ['Neha Iyer', '9876500010', 'Shivaji Park'],
  ['Om Sai Decorators', '9876500011', 'Elphinstone'],
  ['Deepak More', '9876500012', 'Byculla'],
];

const DELIVERY = [['Santosh', '9867000001'], ['Raju', '9867000002'], ['', '']];
const FREE_TEXT = ['Royal White 8742 tinting', 'Colour mixing charge', 'Shade card 1205 matching', 'Delivery charge'];
const MODES = ['cash', 'cash', 'upi', 'upi', 'card', 'bank'];

async function seedSettings() {
  const s = await Setting.getSingleton();
  if (s.address) return;
  await Setting.updateOne(
    { key: SETTINGS_KEY },
    {
      $set: {
        siteName: 'Classic Colour',
        tagline: 'Paints · Hardware · Colour Solutions',
        contactNumber: '9820000000',
        address: 'Shop No. 4, Sample Road, Dadar West, Mumbai 400028',
        gstin: '27AAAAA0000A1Z5',
      },
    },
  );
}

async function main() {
  if (!['development', 'test'].includes(env.NODE_ENV)) {
    throw new Error('Refusing to seed: set NODE_ENV=development. Sample data must never reach a real database.');
  }
  await connectDatabase();

  const hasData = (await Bill.exists({})) || (await Product.exists({})) || (await Purchase.exists({}));
  if (hasData && !RESET) throw new Error('The database already has business data. Re-run with "-- --reset" to wipe it and seed again.');
  if (RESET) await resetBusinessData();

  const owner = await ensureUsers();
  const ctx = ctxFor(owner);
  await seedSettings();

  // Suppliers
  const companyDocs = [];
  for (const c of COMPANIES) companyDocs.push(await companies.createCompany(companySchema.parse(c), ctx));

  // Products (stock arrives through purchases below; a few carry opening stock)
  const productDocs = [];
  for (const [i, [name, unit, purchasePrice, sellingPrice, lowStockThreshold]] of PRODUCTS.entries()) {
    const openingStock = i % 5 === 0 ? (unit === 'PCS' ? 10 : 12.5) : 0;
    productDocs.push(await products.createProduct(createProductSchema.parse({ name, unit, purchasePrice, sellingPrice, lowStockThreshold, openingStock }), ctx));
  }

  // Purchases: a big first stock-up ~5 months ago, then restocks every few weeks with slightly higher rates.
  let purchaseCount = 0;
  const rounds = [160, 120, 85, 50, 25, 8];
  for (const [round, ago] of rounds.entries()) {
    for (const [ci, company] of companyDocs.entries()) {
      const lines = PRODUCTS.map((p, i) => ({ p, i })).filter(({ p }) => p[5] === ci);
      const chosen = round === 0 ? lines : lines.filter(() => rand() < 0.6);
      if (!chosen.length) continue;
      const items = chosen.map(({ p, i }) => ({
        product: String(productDocs[i]._id),
        qty: round === 0 ? p[6] : Math.max(1, Math.round(p[6] * (0.25 + rand() * 0.3))),
        rate: Math.round(p[2] * (1 + round * 0.012) * 100) / 100,
      }));
      const total = items.reduce((t, x) => t + x.qty * x.rate, 0);
      const paid = round < 4 ? total : pick([0, Math.round(total * 0.5), total]);
      const { purchase } = await purchases.createPurchase(
        createPurchaseSchema.parse({
          company: String(company._id),
          invoiceNo: `INV-${ci + 1}${String(round + 1).padStart(2, '0')}${between(10, 99)}`,
          date: daysAgo(ago + ci, 10),
          items,
          payment: { amount: Math.round(paid * 100) / 100, mode: pick(['bank', 'upi', 'cash']) },
          notes: round === 0 ? 'Opening stock-up' : '',
        }),
        ctx,
      );
      purchaseCount += 1;
      if (round === rounds.length - 1 && purchase.balanceDue > 0 && ci === 0) {
        await companies.payCompany(String(company._id), companyPaymentSchema.parse({ amount: Math.round(purchase.balanceDue * 0.4), mode: 'bank', reference: 'NEFT sample' }), ctx);
      }
    }
  }

  // Bills: ~70 over the same five months, oldest first so numbers run in date order.
  const billDates = Array.from({ length: 70 }, () => between(1, 150)).sort((a, b) => b - a);
  const created = [];
  let skipped = 0;
  for (const ago of billDates) {
    const [name, phone, address] = pick(CUSTOMERS);
    const [dName, dPhone] = pick(DELIVERY);
    const lineCount = between(1, 4);
    const items = [];
    for (let l = 0; l < lineCount; l += 1) {
      const i = between(0, PRODUCTS.length - 1);
      const [pName, unit, , selling] = PRODUCTS[i];
      if (items.some((x) => x.product === String(productDocs[i]._id))) continue;
      const qty = unit === 'PCS' ? between(1, 6) : unit === 'KG' ? between(2, 40) : pick([1, 4, 10, 20, 2.5]);
      items.push({ product: String(productDocs[i]._id), description: pName, qty, rate: selling, discountPercent: pick([0, 0, 0, 5, 10]) });
    }
    if (rand() < 0.2) items.push({ description: pick(FREE_TEXT), qty: 1, rate: pick([50, 100, 150]), discountPercent: 0 });

    const gross = items.reduce((t, x) => t + x.qty * x.rate * (1 - x.discountPercent / 100), 0);
    const style = rand();
    const amount = style < 0.6 ? gross : style < 0.85 ? Math.round(gross * 0.5) : style < 0.93 ? 0 : Math.ceil(gross / 1000) * 1000 + 500;
    try {
      const { bill } = await bills.createBill(
        createBillSchema.parse({
          date: daysAgo(ago, between(9, 19)),
          customer: { phone, name, address },
          deliveryPerson: { name: dName, phone: dPhone },
          items,
          payment: { amount: Math.round(amount * 100) / 100, mode: pick(MODES), useAdvance: true },
        }),
        ctx,
      );
      created.push(bill);
    } catch (err) {
      // Not enough stock for this random mix: skip it, exactly as the counter would be refused.
      if (err.statusCode === 409) skipped += 1;
      else throw err;
    }
  }

  // Later payments, an advance deposit, an advance applied, a refund and a cancelled bill.
  const unpaid = created.filter((b) => b.balanceDue > 0);
  for (const bill of unpaid.slice(0, 6)) {
    await bills.addBillPayment(String(bill._id), billPaymentSchema.parse({ amount: Math.min(bill.balanceDue, Math.round(bill.balanceDue * 0.6) + 1), mode: 'upi', useAdvance: false }), ctx);
  }
  const depositor = await customers.findByPhone(CUSTOMERS[2][1]);
  if (depositor) {
    await customers.receivePayment(String(depositor._id), receivePaymentSchema.parse({ amount: 5000, mode: 'cash', applyToBills: false, note: 'Advance for upcoming site work' }), ctx);
    const fresh = await customers.getCustomer(String(depositor._id));
    if (fresh.stats.outstanding > 0) await customers.applyAdvance(String(depositor._id), ctx);
  }
  const refunder = await customers.findByPhone(CUSTOMERS[4][1]);
  if (refunder) {
    await customers.receivePayment(String(refunder._id), receivePaymentSchema.parse({ amount: 1200, mode: 'upi', applyToBills: false }), ctx);
    const fresh = await customers.getCustomer(String(refunder._id));
    if (fresh.advanceBalance >= 200) await customers.refundAdvance(String(refunder._id), { amount: 200, mode: 'upi', note: 'Returned unused advance' }, ctx);
  }
  const toCancel = created.find((b) => b.paidAmount > 0 && b.balanceDue === 0);
  if (toCancel) await bills.cancelBill(String(toCancel._id), cancelBillSchema.parse({ reason: 'Customer returned unopened tins (sample)', refundTo: 'advance' }), ctx);

  // A stock correction with a reason.
  await products.adjustStock(String(productDocs[12]._id), adjustStockSchema.parse({ mode: 'remove', qty: 1, reason: 'Damaged brush found during count' }), ctx);

  console.log(`✅ Sample data ready: ${companyDocs.length} companies, ${productDocs.length} products, ${purchaseCount} purchases, ${created.length} bills${skipped ? ` (${skipped} skipped for stock)` : ''}.`);
  console.log('   Check consistency any time with: npm run db:rebuild');
}

main()
  .catch((err) => {
    console.error(`❌ ${err.message}`);
    if (!err.message?.startsWith('Refusing') && !err.message?.includes('already has')) console.error(err.stack);
    process.exitCode = 1;
  })
  .finally(disconnectDatabase);
