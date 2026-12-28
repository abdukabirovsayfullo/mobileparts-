import { debtCustomerError } from '../src/utils/checkoutCustomer';
import { allocateSplitPayment } from '../src/utils/paymentParts';
import { protectDebtOwnership } from '../src/utils/debtOwnership';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { miniAppPrice } from '../src/utils/miniAppPrice';
import { 
  Product, 
  StockMovement, 
  DebtRecord, 
  SupplierDebtRecord, 
  StoreSettings,
  OnlineOrder,
  OnlineOrderItem,
  TelegramMiniAppOrderPayload,
  OnlineOrderStatus,
  SaleReceiptData
} from '../src/types';
import type { AuthUser, CashExpense, CashExpenseCategory, CashShift, Currency, CustomerProfile, InventoryCount, InventoryCountLine } from '../src/types';
import { currencyOf, roundMoney } from '../src/utils/money';
import { applyRefundToDebts, isWithinWorkerWindow, normalizeName, refundAmount, returnableQuantity, returnedQuantity, sameCustomer } from './returnLogic';
import { tashkentDate } from './expenseLogic';
import { applyCustomerCredit, customerCreditBalance, customerDebtTotal, customerNetBalance, customerLedger, CustomerLedger, customerResolver, dedupeDebtPaymentHistory, firstNameToken, makeCustomerCredit, planCustomerPayment, saleAccounting, sameCustomerDebts } from '../src/utils/saleAccounting';
import { normalizeSearchText } from '../src/utils/customerSearch';

export class OwnerApprovalRequiredError extends Error {
  constructor(message = "7 kundan eski sotuvni qaytarish uchun Rahbar PIN'i kerak.") { super(message); this.name = 'OwnerApprovalRequiredError'; }
}

export interface ReturnableLine {
  movementId: string; productId: string; productName: string; soldQuantity: number; returnedQuantity: number; returnableQuantity: number; unitRefund: number; lineTotal: number;
}
export interface ReturnableSale {
  key: string; currency: Currency; receiptNumber: string; timestamp: string; customerName: string; customerPhone?: string; employeeName: string; paymentMethod?: string; withinWorkerWindow: boolean; lines: ReturnableLine[];
}
import { 
  INITIAL_PRODUCTS, 
  INITIAL_MOVEMENTS,
  INITIAL_DEBTS,
  INITIAL_SUPPLIER_DEBTS,
  DEFAULT_CATEGORIES, 
  STORE_INFO 
} from '../src/data/initialData';

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  enabled: boolean;
  autoAlertLowStock: boolean;
  autoPrintOnlineOrders?: boolean;
  lastAlertSentAt?: string;
  /** Kunlik zaxira yuboriladigan shaxsiy chat (guruh emas: bazada mijozlar ma'lumoti bor). */
  backupChatId?: string;
  backupEnabled?: boolean;
  lastBackupDay?: string;
  lastBackupAt?: string;
  lastBackupError?: string;
  /** Rahbarga oxirgi yuborilgan haftalik nasiya hisobotining yakshanba kesimi (ms). */
  lastOwnerWeeklyCutoff?: number;
  lastOwnerWeeklyError?: string;
}

/** Kanal reklamasi sozlamalari va avtomatik post jadvali. */
export interface PromoSettings {
  title: string;
  phones: string;
  address: string;
  link: string;
  channel: string;
  extra: string;
  /** Avtomatik post: har N kunda kanalga brendlar bo'yicha rasmlar. */
  autoEnabled: boolean;
  intervalDays: number;
  /** Toshkent vaqti bo'yicha soat (0–23). */
  hour: number;
  /** Bo'sh — omborda tovari bor barcha kategoriyalar. */
  categories: string[];
  lastRunAt?: string;
  lastResult?: string;
}

export const DEFAULT_PROMO_SETTINGS: PromoSettings = {
  title: 'MobileParts Paxtaobod',
  phones: '+998 95 200 13 33, +998 91 174 13 33',
  address: 'Paxtaobod, Beeline ofisi · Yoqubov stoyankasi yonida',
  link: 't.me/mobilepartsuz',
  channel: '@mobilepartsuz',
  extra: '',
  autoEnabled: false,
  intervalDays: 3,
  hour: 10,
  categories: []
};

export interface PosDatabaseState {
  apiKey: string;
  storeInfo: StoreSettings;
  categories: string[];
  products: Product[];
  movements: StockMovement[];
  debts: DebtRecord[];
  supplierDebts: SupplierDebtRecord[];
  onlineOrders: OnlineOrder[];
  expenses: CashExpense[];
  cashShifts: CashShift[];
  customers: CustomerProfile[];
  telegramConfig?: TelegramConfig;
  promoSettings?: PromoSettings;
  inventoryCounts?: InventoryCount[];
  lastUpdated: string;
  deviceLastMerge?: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'pos_database.json');

const withoutLegacyPin = (settings: StoreSettings): StoreSettings => {
  const { adminPin: _adminPin, ...safeSettings } = settings;
  return safeSettings;
};

const LEGACY_PUBLIC_API_KEY = 'pb_pos_sec_77a94d8b';
const DEFAULT_API_KEY = process.env.POS_API_KEY || `mp_${crypto.randomBytes(32).toString('base64url')}`;
const DEMO_PRODUCT_KEYS = new Set(
  INITIAL_PRODUCTS.map(product => `${product.id}\u0000${product.barcode}\u0000${product.name}`)
);
const removeDemoProducts = (products: Product[]): Product[] => products.filter(product =>
  !DEMO_PRODUCT_KEYS.has(`${product.id}\u0000${product.barcode}\u0000${product.name}`)
);
const DEMO_MOVEMENT_IDS = new Set(INITIAL_MOVEMENTS.map(item => item.id));
const DEMO_DEBT_IDS = new Set(INITIAL_DEBTS.map(item => item.id));
const DEMO_SUPPLIER_DEBT_IDS = new Set(INITIAL_SUPPLIER_DEBTS.map(item => item.id));
const removeDemoMovements = (items: StockMovement[]) => items.filter(item => !DEMO_MOVEMENT_IDS.has(item.id));
// Bekor qilingan nasiya doim yopiq: eski sinxron birlashtirish qoldiqni qayta tiklab yuborgan yozuvlar ham tuzaladi.
const closeCancelledDebt = (item: DebtRecord): DebtRecord =>
  item.cancelledAt && (item.status !== 'yopildi' || item.remainingAmount !== 0) ? { ...item, status: 'yopildi', remainingAmount: 0 } : item;
const removeDemoDebts = (items: DebtRecord[]) => items.filter(item => !DEMO_DEBT_IDS.has(item.id)).map(closeCancelledDebt).map(dedupeDebtPaymentHistory);
const removeDemoSupplierDebts = (items: SupplierDebtRecord[]) => items.filter(item => !DEMO_SUPPLIER_DEBT_IDS.has(item.id));

class DataStore {
  private state: PosDatabaseState;
  private isSaving = false;

  constructor() {
    this.state = this.loadDatabase();
    // Eski brauzer PINi kabi endi ruxsat etilmaydigan maydonlarni diskdan ham
    // darhol chiqarib tashlaydi. Yozish vaqtinchalik fayl orqali atomik bajariladi.
    this.saveDatabaseSync(this.state);
  }

  private loadDatabase(): PosDatabaseState {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          apiKey: parsed.apiKey && parsed.apiKey !== LEGACY_PUBLIC_API_KEY ? parsed.apiKey : DEFAULT_API_KEY,
          storeInfo: withoutLegacyPin(parsed.storeInfo || STORE_INFO),
          categories: Array.isArray(parsed.categories) ? parsed.categories : DEFAULT_CATEGORIES,
          products: Array.isArray(parsed.products) ? removeDemoProducts(parsed.products) : [],
          movements: Array.isArray(parsed.movements) ? removeDemoMovements(parsed.movements) : [],
          debts: Array.isArray(parsed.debts) ? removeDemoDebts(parsed.debts) : [],
          supplierDebts: Array.isArray(parsed.supplierDebts) ? removeDemoSupplierDebts(parsed.supplierDebts) : [],
          onlineOrders: Array.isArray(parsed.onlineOrders) ? parsed.onlineOrders : [],
          expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
          cashShifts: Array.isArray(parsed.cashShifts) ? parsed.cashShifts : [],
          customers: Array.isArray(parsed.customers) ? parsed.customers : [],
          telegramConfig: parsed.telegramConfig || {
            botToken: process.env.TELEGRAM_BOT_TOKEN || '',
            chatId: process.env.TELEGRAM_CHAT_ID || '',
            enabled: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
            autoAlertLowStock: true,
            autoPrintOnlineOrders: true
          },
          ...(parsed.promoSettings && typeof parsed.promoSettings === 'object' ? { promoSettings: parsed.promoSettings } : {}),
          lastUpdated: parsed.lastUpdated || new Date().toISOString(),
          ...(typeof parsed.deviceLastMerge === 'string' ? { deviceLastMerge: parsed.deviceLastMerge } : {})
        };
      }
    } catch (err) {
      console.error('[DataStore] Error reading database file, using fallback initial data:', err);
    }

    const initialState: PosDatabaseState = {
      apiKey: DEFAULT_API_KEY,
      storeInfo: withoutLegacyPin(STORE_INFO),
      categories: DEFAULT_CATEGORIES,
      products: [],
      movements: [],
      debts: [],
      supplierDebts: [],
      onlineOrders: [],
      expenses: [],
      cashShifts: [],
      customers: [],
      telegramConfig: {
        botToken: process.env.TELEGRAM_BOT_TOKEN || '',
        chatId: process.env.TELEGRAM_CHAT_ID || '',
        enabled: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
        autoAlertLowStock: true,
        autoPrintOnlineOrders: true
      },
      lastUpdated: new Date().toISOString()
    };

    this.saveDatabaseSync(initialState);
    return initialState;
  }

  private saveDatabaseSync(state: PosDatabaseState, throwOnError = false) {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const safeState = { ...state, storeInfo: withoutLegacyPin(state.storeInfo) };
      const tempFile = `${DB_FILE}.tmp`;
      fs.writeFileSync(tempFile, JSON.stringify(safeState, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tempFile, DB_FILE);
    } catch (err) {
      if (throwOnError) throw err;
      console.error('[DataStore] Failed to write database file:', err);
    }
  }

  private scheduleSave() {
    if (process.env.POS_LOCAL_DEVICE === '1') {
      this.saveDatabaseSync(this.state, true);
      return;
    }
    if (this.isSaving) return;
    this.isSaving = true;
    setTimeout(() => {
      try {
        this.saveDatabaseSync(this.state);
      } finally {
        this.isSaving = false;
      }
    }, 200);
  }

  public replaceReplicaState(state: PosDatabaseState) {
    const protectedDebts = protectDebtOwnership(state.debts, this.state.debts, state.movements);
    if (protectedDebts.some((d, i) => ['customerName', 'customerPhone', 'movementId', 'currency'].some(k => (d as any)[k] !== (state.debts[i] as any)[k]))) {
      throw new Error('Nasiya egasini almashtiradigan nusxa qabul qilinmadi. Qurilmani yangilang va qayta sinxronlang.');
    }
    this.saveDatabaseSync(state, true);
    this.state = state;
  }

  public getState(): PosDatabaseState {
    return this.state;
  }

  public getApiKey(): string {
    return this.state.apiKey || DEFAULT_API_KEY;
  }

  public setApiKey(key: string): string {
    this.state.apiKey = key.trim();
    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return this.state.apiKey;
  }

  public getCategories(): string[] {
    return this.state.categories || [];
  }

  public setCategories(categories: string[]): string[] {
    this.state.categories = categories;
    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return this.state.categories;
  }

  // --- Doimiy mijozlar reestri (serverda saqlanadi, Rahbar va ishchi uchun umumiy) ---
  private static customerKey(name: string, phone: string): string {
    const digits = (phone || '').replace(/\D/g, '');
    // Bir telefon + boshqa ism = boshqa odam (telefon adashib yozilgan bo'lishi mumkin).
    return digits.length >= 9 ? `p:${digits.slice(-9)}|${firstNameToken(name)}` : `n:${normalizeSearchText(name)}`;
  }

  private static isGenericCustomer(name: string): boolean {
    const n = normalizeName(name);
    return !n || n.includes('dokon mijozi') || n.includes("do'kon mijozi") || n.includes('chakana mijoz');
  }

  public listCustomers(query = '', limit = 200): CustomerProfile[] {
    const tokens = normalizeName(query).split(' ').filter(Boolean);
    const list = (this.state.customers || []).filter(c => {
      if (tokens.length === 0) return true;
      const text = normalizeName(`${c.name} ${c.phone} ${c.address}`);
      return tokens.every(t => text.includes(t));
    });
    return list
      .slice()
      .sort((a, b) => (b.lastVisit || b.createdAt || '').localeCompare(a.lastVisit || a.createdAt || '') || a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  private static phoneTail(phone?: string): string {
    const digits = String(phone || '').replace(/\D/g, '');
    return digits.length >= 9 ? digits.slice(-9) : '';
  }

  /**
   * Telefon va ism kaliti mos kelmaganda ham bir xil odamni topish:
   * - telefon berilgan, reestrda shu ismli TELEFONSIZ yozuv bor → o'sha (telefon qo'shiladi);
   * - telefon berilmagan, shu ismli yozuv faqat BITTA → o'sha.
   * Bir ism bir nechta telefon bilan bo'lsa taxmin qilinmaydi.
   */
  private findCustomerByNameAcrossPhone(name: string, phone?: string): CustomerProfile | undefined {
    const clean = normalizeSearchText(name);
    if (!clean) return undefined;
    const sameName = (this.state.customers || []).filter(c => normalizeSearchText(c.name) === clean);
    if (DataStore.phoneTail(phone)) {
      const withoutPhone = sameName.filter(c => !DataStore.phoneTail(c.phone));
      const withOtherPhone = sameName.filter(c => DataStore.phoneTail(c.phone));
      return withOtherPhone.length === 0 && withoutPhone.length === 1 ? withoutPhone[0] : undefined;
    }
    const phones = new Set(sameName.map(c => DataStore.phoneTail(c.phone)).filter(Boolean));
    return sameName.length === 1 || phones.size === 1 ? sameName.find(c => DataStore.phoneTail(c.phone)) || sameName[0] : undefined;
  }

  /**
   * Savdo/nasiyada telefon yozilmagan bo'lsa, shu ismli mijozning yagona telefoni olinadi
   * (avvalgi nasiyalar yoki doimiy mijozlar reestridan). Shunda yangi nasiya eski qarzga qo'shiladi.
   */
  public resolveCustomerPhone(name: string, phone?: string): string {
    const given = String(phone || '').trim();
    if (DataStore.phoneTail(given) || DataStore.isGenericCustomer(name)) return given;
    const clean = normalizeSearchText(name);
    if (!clean) return given;
    const candidates = [
      ...this.state.debts.map(d => ({ name: d.customerName, phone: d.customerPhone })),
      ...(this.state.customers || []).map(c => ({ name: c.name, phone: c.phone }))
    ].filter(c => normalizeSearchText(c.name) === clean);
    const tails = new Map<string, string>();
    for (const c of candidates) {
      const tail = DataStore.phoneTail(c.phone);
      if (tail && !tails.has(tail)) tails.set(tail, c.phone.trim());
    }
    if (tails.size !== 1) return given;
    // Shu telefon boshqa ismli odamda ham uchrasa, telefon adashib yozilgan bo'lishi mumkin:
    // uni yangi yozuvlarga tarqatmaymiz.
    const [tail, value] = [...tails.entries()][0];
    const first = firstNameToken(name);
    const shared = [
      ...this.state.debts.map(d => ({ name: d.customerName, phone: d.customerPhone })),
      ...(this.state.customers || []).map(c => ({ name: c.name, phone: c.phone }))
    ].some(c => DataStore.phoneTail(c.phone) === tail && firstNameToken(c.name) !== first);
    return shared ? given : value;
  }

  public upsertCustomer(input: { name: string; phone?: string; address?: string; notes?: string; visited?: boolean }, allowUpdate = true): CustomerProfile {
    const name = String(input.name || '').trim().slice(0, 80);
    const phone = String(input.phone || '').trim().slice(0, 30);
    const address = String(input.address || '').trim().slice(0, 160);
    const notes = String(input.notes || '').trim().slice(0, 300);
    if (name.length < 2) throw new Error("Mijoz ismi kamida 2 ta belgidan iborat bo'lishi kerak.");
    if (DataStore.isGenericCustomer(name)) throw new Error("Umumiy nom (Do'kon mijozi) doimiy mijoz bo'la olmaydi.");
    const now = new Date().toISOString();
    this.state.customers ||= [];
    const key = DataStore.customerKey(name, phone);
    const existing = this.state.customers.find(c => DataStore.customerKey(c.name, c.phone) === key)
      || this.findCustomerByNameAcrossPhone(name, phone);
    if (existing) {
      // Kassir mavjud mijozning ismi, manzili yoki izohini bilmasdan o'zgartirib
      // yubormasligi kerak. Savdo va Rahbar amallari esa reestrni yangilashi mumkin.
      if (!allowUpdate) return existing;
      existing.name = name;
      if (phone.replace(/\D/g, '').length >= 9) existing.phone = phone;
      if (address) existing.address = address;
      if (notes) existing.notes = notes;
      if (input.visited) existing.lastVisit = now;
      this.scheduleSave();
      return existing;
    }
    const customer: CustomerProfile = { id: `cust-${crypto.randomUUID()}`, name, phone, address, notes: notes || undefined, createdAt: now, lastVisit: input.visited ? now : undefined };
    this.state.customers.push(customer);
    this.scheduleSave();
    return customer;
  }

  /** Rahbar: doimiy mijoz ma'lumotini tahrirlash. Ism/telefon o'zgarsa, shu mijozning nasiyalari ham yangilanadi. */
  public updateCustomer(
    id: string,
    input: { name: string; phone?: string; address?: string; notes?: string },
    options: { updateDebts?: boolean } = {}
  ): { customer: CustomerProfile; debtsUpdated: number } {
    const customer = (this.state.customers || []).find(c => c.id === id);
    if (!customer) throw new Error('Mijoz topilmadi.');
    const name = String(input.name || '').trim().slice(0, 80);
    const phone = String(input.phone ?? '').trim().slice(0, 30);
    if (name.length < 2) throw new Error("Mijoz ismi kamida 2 ta belgidan iborat bo'lishi kerak.");
    if (DataStore.isGenericCustomer(name)) throw new Error("Umumiy nom (Do'kon mijozi) doimiy mijoz bo'la olmaydi.");
    const digits = phone.replace(/\D/g, '');
    if (digits.length > 0 && digits.length < 9 && phone !== '+998') throw new Error("Telefon raqami to'liq emas.");
    const newKey = DataStore.customerKey(name, phone);
    const clash = this.state.customers.find(c => c.id !== id && DataStore.customerKey(c.name, c.phone) === newKey);
    if (clash) throw new Error(`Bu telefon/ism bilan boshqa mijoz bor: ${clash.name}.`);

    const oldName = customer.name;
    const oldPhone = customer.phone;
    let debtsUpdated = 0;
    if (options.updateDebts !== false && (oldName !== name || oldPhone !== phone)) {
      const nowIso = new Date().toISOString();
      // Sotuv cheklaridagi ism ham yangilanadi: aks holda chekda eski ism, nasiyada yangi ism
      // qolib, qaytarish va tarix ularni ikki xil odam deb hisoblaydi.
      const saleIds = new Set<string>();
      for (const debt of sameCustomerDebts(this.state.debts, oldName, oldPhone)) if (debt.movementId) saleIds.add(debt.movementId);
      const batches = new Set(this.state.movements.filter(m => saleIds.has(m.id) && m.batchSaleId).map(m => m.batchSaleId as string));
      for (const m of this.state.movements) {
        if (m.type !== 'chiqim' && m.type !== 'vazvrat') continue;
        const linked = saleIds.has(m.id) || (m.batchSaleId && batches.has(m.batchSaleId));
        if (!linked && !sameCustomer(m.counterparty || '', m.customerPhone, oldName, oldPhone)) continue;
        m.counterparty = name;
        if (digits.length >= 9) m.customerPhone = phone;
      }
      for (const debt of sameCustomerDebts(this.state.debts, oldName, oldPhone)) {
        // Iz qoladi: nasiya qaysi ism/telefondan o'zgartirilgani keyin ko'rinadi.
        debt.auditLog = [...(debt.auditLog || []), { date: nowIso, action: 'tahrir', details: `Mijoz tahriri: "${debt.customerName}" ${debt.customerPhone || ''} → "${name}" ${digits.length >= 9 ? phone : debt.customerPhone || ''}`.trim() }];
        debt.customerName = name;
        if (digits.length >= 9) debt.customerPhone = phone;
        debtsUpdated++;
      }
    }
    customer.name = name;
    customer.phone = phone;
    customer.address = String(input.address ?? customer.address ?? '').trim().slice(0, 160);
    const notes = String(input.notes ?? '').trim().slice(0, 300);
    customer.notes = notes || undefined;
    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return { customer, debtsUpdated };
  }

  /**
   * Rahbar: mijozni va uning BARCHA nasiyalarini butunlay o'chirish (izsiz).
   * Savdo yozuvlari (ombor harakatlari, kunlik tushum) o'zgarmaydi.
   */
  public purgeCustomer(name: string, phone?: string): { debtsRemoved: number; debtIds: string[]; customerIds: string[]; remainingRemoved: Record<string, number> } {
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2 || DataStore.isGenericCustomer(cleanName)) throw new Error("Bu mijozni o'chirib bo'lmaydi (umumiy nom).");
    const debts = sameCustomerDebts(this.state.debts, cleanName, phone);
    const ids = new Set(debts.map(d => d.id));
    const remainingRemoved: Record<string, number> = {};
    for (const d of debts) {
      const c = d.currency === 'USD' ? 'USD' : 'UZS';
      if (d.status !== 'yopildi' && !d.cancelledAt) remainingRemoved[c] = (remainingRemoved[c] || 0) + Math.max(0, d.remainingAmount);
    }
    const customers = this.state.customers || [];
    const keyOf = customerResolver([
      ...this.state.debts,
      ...customers.map(c => ({ customerName: c.name, customerPhone: c.phone })),
      { customerName: cleanName, customerPhone: phone }
    ]);
    const identity = keyOf(cleanName, phone);
    const customerIds = customers.filter(c => keyOf(c.name, c.phone) === identity).map(c => c.id);
    if (!ids.size && !customerIds.length) throw new Error('Mijoz topilmadi.');
    this.state.debts = this.state.debts.filter(d => !ids.has(d.id));
    this.state.customers = customers.filter(c => !customerIds.includes(c.id));
    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return { debtsRemoved: ids.size, debtIds: [...ids], customerIds, remainingRemoved };
  }

  public deleteCustomer(id: string): boolean {
    const before = (this.state.customers || []).length;
    this.state.customers = (this.state.customers || []).filter(c => c.id !== id);
    if (this.state.customers.length === before) return false;
    this.scheduleSave();
    return true;
  }

  /** Savdodan keyin: ismi va telefoni bor mijoz avtomatik reestrga qo'shiladi va oxirgi tashrifi yangilanadi. */
  public rememberSaleCustomer(name?: string, phone?: string, address?: string): void {
    const cleanName = String(name || '').trim();
    if (DataStore.isGenericCustomer(cleanName) || cleanName.length < 2) return;
    if (String(phone || '').replace(/\D/g, '').length < 9) return;
    try { this.upsertCustomer({ name: cleanName, phone, address, visited: true }); } catch { /* reestr xatosi savdoga halal bermasin */ }
  }

  // --- Kassadan olingan pul (audit tarixi o'chirilmaydi) ---
  public getExpenses(): CashExpense[] {
    return this.state.expenses || [];
  }

  public addExpense(input: {
    recipient: string;
    amount: number;
    reason: string;
    category: CashExpenseCategory;
  }, user: AuthUser): CashExpense {
    const recipient = input.recipient.trim();
    const reason = input.reason.trim();
    const amount = Math.round(Number(input.amount));
    const allowedCategories: CashExpenseCategory[] = ['tushlik', 'taminotchi', 'transport', 'boshqa'];
    if (!recipient) throw new Error('Pulni kim olgani kiritilishi shart.');
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Chiqim summasi 0 dan katta bo'lishi kerak.");
    if (reason.length < 3) throw new Error("Chiqim sababi kamida 3 ta belgidan iborat bo'lishi kerak.");
    if (!allowedCategories.includes(input.category)) throw new Error("Chiqim turi noto'g'ri.");

    const expense: CashExpense = {
      id: `expense-${crypto.randomUUID()}`,
      occurredAt: new Date().toISOString(),
      recipient,
      amount,
      reason,
      category: input.category,
      createdById: user.id,
      createdByName: user.name
    };
    this.state.expenses ||= [];
    this.state.expenses.unshift(expense);
    this.state.lastUpdated = expense.occurredAt;
    this.scheduleSave();
    return expense;
  }

  public cancelExpense(id: string, reason: string, user: AuthUser): CashExpense {
    const expense = this.getExpenses().find(item => item.id === id);
    if (!expense) throw new Error('Chiqim topilmadi.');
    if (expense.cancelledAt) throw new Error('Bu chiqim avval bekor qilingan.');
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) throw new Error("Bekor qilish sababi kamida 3 ta belgidan iborat bo'lishi kerak.");
    expense.cancelledAt = new Date().toISOString();
    expense.cancelledById = user.id;
    expense.cancelledByName = user.name;
    expense.cancellationReason = cleanReason;
    this.state.lastUpdated = expense.cancelledAt;
    this.scheduleSave();
    return expense;
  }

  public getCashShifts(): CashShift[] {
    return this.state.cashShifts || [];
  }

  public getClosedShift(employeeId: string, businessDate: string): CashShift | undefined {
    return this.getCashShifts().find(item => item.employeeId === employeeId && item.businessDate === businessDate && !item.reopenedAt);
  }

  public closeCashShift(shift: CashShift): CashShift {
    if (this.getClosedShift(shift.employeeId, shift.businessDate)) throw new Error('Bu smena avval yopilgan.');
    this.state.cashShifts ||= [];
    this.state.cashShifts.unshift(shift);
    this.state.lastUpdated = shift.closedAt;
    this.scheduleSave();
    return shift;
  }

  public reopenCashShift(id: string, reason: string, user: AuthUser): CashShift {
    const shift = this.getCashShifts().find(item => item.id === id);
    if (!shift) throw new Error('Smena topilmadi.');
    if (shift.reopenedAt) throw new Error('Smena allaqachon qayta ochilgan.');
    if (reason.trim().length < 3) throw new Error("Qayta ochish sababini yozing.");
    shift.reopenedAt = new Date().toISOString();
    shift.reopenedById = user.id;
    shift.reopenedByName = user.name;
    shift.reopenReason = reason.trim();
    this.state.lastUpdated = shift.reopenedAt;
    this.scheduleSave();
    return shift;
  }

  // --- Inventarizatsiya ---
  public getInventoryCounts(limit = 50): InventoryCount[] {
    return (this.state.inventoryCounts || []).slice(0, limit);
  }

  /**
   * Sanoq natijasini omborga yozadi: har tovarga (sanalgan − sanoq boshidagi qoldiq) farqi qo'shiladi,
   * shuning uchun sanoq paytidagi sotuvlar yo'qolmaydi. Sanalmagan tovarlarga tegilmaydi.
   */
  public applyInventoryCount(
    input: { startedAt?: string; note?: string; category?: string; lines: Array<{ productId: string; expected: number; counted: number }> },
    actor?: { id?: string; name?: string }
  ): InventoryCount {
    if (!Array.isArray(input.lines) || !input.lines.length) throw new Error('Sanalgan tovar yo\'q.');
    const seen = new Set<string>();
    for (const line of input.lines) {
      if (seen.has(line.productId)) throw new Error('Bitta tovar ikki marta yuborildi.');
      seen.add(line.productId);
      if (!Number.isInteger(line.counted) || line.counted < 0 || !Number.isInteger(line.expected) || line.expected < 0) {
        throw new Error('Sanoq soni 0 yoki undan katta butun son bo\'lishi kerak.');
      }
      if (!this.state.products.some(p => p.id === line.productId)) throw new Error('Tovar topilmadi (o\'chirilgan bo\'lishi mumkin). Sanoqni yangilang.');
    }
    const now = new Date().toISOString();
    const lines: InventoryCountLine[] = input.lines.map(line => {
      const product = this.state.products.find(p => p.id === line.productId)!;
      const before = product.stock;
      const after = Math.max(0, before + (line.counted - line.expected));
      product.stock = after;
      return { productId: product.id, name: product.name, category: product.category, expected: line.expected, counted: line.counted, before, after, unitCost: Number(product.purchasePrice) || 0 };
    });
    const short = lines.filter(l => l.counted < l.expected);
    const over = lines.filter(l => l.counted > l.expected);
    const record: InventoryCount = {
      id: `inv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      startedAt: String(input.startedAt || now),
      createdAt: now,
      byName: actor?.name,
      note: String(input.note || '').trim() || undefined,
      category: String(input.category || '').trim() || undefined,
      lines,
      totals: {
        lines: lines.length,
        shortQty: short.reduce((s, l) => s + l.expected - l.counted, 0),
        shortCost: Math.round(short.reduce((s, l) => s + (l.expected - l.counted) * l.unitCost, 0)),
        overQty: over.reduce((s, l) => s + l.counted - l.expected, 0),
        overCost: Math.round(over.reduce((s, l) => s + (l.counted - l.expected) * l.unitCost, 0))
      }
    };
    this.state.inventoryCounts = [record, ...(this.state.inventoryCounts || [])];
    this.state.lastUpdated = now;
    this.scheduleSave();
    return record;
  }

  // --- Telegram Integration ---
  public getTelegramConfig(): TelegramConfig {
    if (!this.state.telegramConfig) {
      this.state.telegramConfig = {
        botToken: process.env.TELEGRAM_BOT_TOKEN || '',
        chatId: process.env.TELEGRAM_CHAT_ID || '',
        enabled: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
        autoAlertLowStock: true
      };
    }
    return this.state.telegramConfig;
  }

  public setTelegramConfig(config: Partial<TelegramConfig>): TelegramConfig {
    const current = this.getTelegramConfig();
    this.state.telegramConfig = {
      ...current,
      ...config,
      botToken: config.botToken !== undefined ? config.botToken.trim() : current.botToken,
      chatId: config.chatId !== undefined ? config.chatId.trim() : current.chatId,
      enabled: config.enabled !== undefined ? config.enabled : current.enabled,
      autoAlertLowStock: config.autoAlertLowStock !== undefined ? config.autoAlertLowStock : current.autoAlertLowStock,
      lastAlertSentAt: config.lastAlertSentAt || current.lastAlertSentAt
    };
    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return this.state.telegramConfig;
  }

  // --- Kanal reklamasi ---
  public getPromoSettings(): PromoSettings {
    return { ...DEFAULT_PROMO_SETTINGS, ...(this.state.promoSettings || {}) };
  }

  public setPromoSettings(patch: Partial<PromoSettings>): PromoSettings {
    this.state.promoSettings = { ...this.getPromoSettings(), ...patch };
    this.scheduleSave();
    return this.state.promoSettings;
  }

  // --- Products ---
  public getProducts(): Product[] {
    return this.state.products;
  }

  public getProductById(idOrBarcode: string): Product | undefined {
    const q = String(idOrBarcode || '').toLowerCase().trim();
    if (!q) return undefined;
    return this.state.products.find(p =>
      String(p.id || '').toLowerCase().trim() === q ||
      String(p.barcode || '').toLowerCase().trim() === q
    );
  }

  public saveProduct(productData: Partial<Product> & { name: string }): Product {
    const existingIndex = productData.id 
      ? this.state.products.findIndex(p => p.id === productData.id) 
      : productData.barcode 
        ? this.state.products.findIndex(p => p.barcode === productData.barcode)
        : -1;

    // Tovar valyutasi birinchi saqlashda belgilanadi; mavjud tovarniki o'zgarmaydi.
    const productCurrency = currencyOf(existingIndex >= 0 ? this.state.products[existingIndex] : productData);
    const purchasePrice = Number(productData.purchasePrice || productData.costPrice || 0);
    const sellingPrice = Number(productData.sellingPrice || (productCurrency === 'USD' ? roundMoney(purchasePrice * 1.5, 'USD') : Math.round((purchasePrice * 1.5) / 1000) * 1000));
    const wholesalePrice = Number(productData.wholesalePrice || (productCurrency === 'USD' ? roundMoney(sellingPrice * 0.82, 'USD') : Math.round((sellingPrice * 0.82) / 1000) * 1000));

    let savedProduct: Product;

    if (existingIndex >= 0) {
      const current = this.state.products[existingIndex];
      savedProduct = {
        ...current,
        ...productData,
        currency: current.currency,
        purchasePrice: purchasePrice || current.purchasePrice,
        costPrice: purchasePrice || current.costPrice,
        sellingPrice: sellingPrice || current.sellingPrice,
        wholesalePrice: wholesalePrice || current.wholesalePrice,
        stock: productData.stock !== undefined ? Number(productData.stock) : current.stock,
        minStockAlert: productData.minStockAlert !== undefined ? Number(productData.minStockAlert) : current.minStockAlert
      };
      this.state.products[existingIndex] = savedProduct;
    } else {
      const newId = productData.id || `prod-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const newBarcode = productData.barcode || String(478000 + this.state.products.length + 1);
      savedProduct = {
        id: newId,
        name: productData.name,
        category: productData.category || 'Boshqa',
        brand: productData.brand || 'Universal',
        barcode: newBarcode,
        ...(productCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        purchasePrice,
        costPrice: purchasePrice,
        wholesalePrice,
        sellingPrice,
        stock: Number(productData.stock || 0),
        minStockAlert: Number(productData.minStockAlert || 5)
      };
      this.state.products.push(savedProduct);
    }

    // Add category if not exists
    if (savedProduct.category && !this.state.categories.includes(savedProduct.category)) {
      this.state.categories.push(savedProduct.category);
    }

    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return savedProduct;
  }

  public deleteProduct(id: string): boolean {
    const idx = this.state.products.findIndex(p => p.id === id);
    if (idx >= 0) {
      this.state.products.splice(idx, 1);
      this.state.lastUpdated = new Date().toISOString();
      this.scheduleSave();
      return true;
    }
    return false;
  }

  // --- Sales & Kirim ---
  public recordSale(salePayload: {
    items: Array<{ productId?: string; barcode?: string; quantity: number; unitPrice?: number }>;
    customerName?: string;
    customerPhone?: string;
    customerAddress?: string;
    paymentMethod?: 'naqd' | 'click_payme' | 'uzum' | 'nasiya' | 'aralash';
    discount?: number;
    paidNow?: number;
    /** Faqat 'aralash' to'lovda: mijoz naqd bergan qism (qolgani Click). */
    cashPart?: number;
    receiptNumber?: string;
    notes?: string;
    employeeId?: string;
    employeeName?: string;
  }): {
    receiptNumber: string;
    totalRevenue: number;
    totalCost: number;
    totalProfit: number;
    movements: StockMovement[];
    debtRecord?: DebtRecord;
  } {
    const requestedReceipt = String(salePayload.receiptNumber || '').trim();
    const receiptNumber = requestedReceipt || `CHK-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    // A slow connection can make the cashier tap "Sotish" again even though
    // the first request reached the server. The receipt number is the
    // idempotency key: return the original sale instead of reducing stock twice.
    if (requestedReceipt) {
      const existing = this.state.movements.filter(movement =>
        movement.type === 'chiqim' && !movement.isReturn && movement.receiptNumber === requestedReceipt
      );
      if (existing.length > 0) {
        const movementIds = new Set(existing.map(movement => movement.id));
        const existingCurrency = currencyOf(existing[0]);
        return {
          receiptNumber,
          totalRevenue: roundMoney(existing.reduce((sum, movement) => sum + movement.totalRevenue, 0), existingCurrency),
          totalCost: roundMoney(existing.reduce((sum, movement) => sum + movement.totalCost, 0), existingCurrency),
          totalProfit: roundMoney(existing.reduce((sum, movement) => sum + movement.profit, 0), existingCurrency),
          movements: existing,
          debtRecord: this.state.debts.find(debt => debt.movementId && movementIds.has(debt.movementId))
        };
      }
    }
    const batchSaleId = `batch-${crypto.randomUUID()}`;
    const timestamp = new Date().toISOString();

    let totalRevenue = 0;
    let totalCost = 0;
    const movements: StockMovement[] = [];

    const paymentMethod = salePayload.paymentMethod || 'naqd';
    const customerName = (salePayload.customerName || 'Chakana xaridor').trim();
    const customerPhone = this.resolveCustomerPhone(customerName, salePayload.customerPhone);
    const discount = Math.max(0, Number(salePayload.discount || 0));

    const saleCurrencies = new Set<Currency>();
    // Avval butun savatni tekshiramiz. Bitta xato mahsulot sabab yarim savdo
    // yozilib qolmasligi va qoldiq manfiyga tushmasligi kerak.
    for (const item of salePayload.items) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const product = item.productId
        ? this.getProductById(item.productId)
        : item.barcode
          ? this.getProductById(item.barcode)
          : undefined;
      if (!product) throw new Error(`Tovar topilmadi (${item.productId || item.barcode || 'noma\'lum'})`);
      if (product.stock < qty) throw new Error(`${product.name}: omborda ${product.stock} dona, so'ralgan ${qty} dona.`);
      saleCurrencies.add(currencyOf(product));
    }
    if (saleCurrencies.size > 1) throw new Error("Bitta chekda faqat bitta valyuta bo'lishi mumkin. So'mli va dollarli tovarlarni alohida savdo qiling.");
    const saleCurrency: Currency = saleCurrencies.has('USD') ? 'USD' : 'UZS';
    const previewAmounts = salePayload.items.map(item => {
      const p = this.getProductById(item.productId || item.barcode || '')!;
      return roundMoney(Number(item.unitPrice || p.sellingPrice) * Math.max(1, Math.floor(Number(item.quantity) || 1)), saleCurrency);
    });
    const previewTotal = previewAmounts.reduce((a,b) => a+b, 0);
    if (!['naqd', 'click_payme', 'uzum', 'nasiya', 'aralash'].includes(paymentMethod)) throw new Error("To'lov turi noto'g'ri.");
    const isSplit = paymentMethod === 'aralash';
    if (isSplit) {
      if (saleCurrency !== 'UZS') throw new Error("Aralash to'lov faqat so'mli savdoda bo'ladi.");
      const saleTotal = saleAccounting(previewAmounts, previewTotal, discount, saleCurrency).total;
      const cash = roundMoney(Number(salePayload.cashPart), saleCurrency);
      if (!Number.isFinite(cash) || cash <= 0 || cash >= saleTotal) {
        throw new Error(`Aralash to'lovda naqd qism 0 dan katta va chek summasidan (${saleTotal} so'm) kichik bo'lishi kerak.`);
      }
      salePayload = { ...salePayload, paidNow: saleTotal };
    }
    const preview = saleAccounting(previewAmounts, salePayload.paidNow ?? (paymentMethod === 'nasiya' ? 0 : previewTotal), discount, saleCurrency);
    if (preview.remaining > 0) {
      const error = debtCustomerError(customerName, customerPhone);
      if (error) throw new Error(error);
    }
    const previousCustomerDebt = customerNetBalance(this.state.debts, customerName, customerPhone, saleCurrency);

    for (const item of salePayload.items) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      let product: Product | undefined;

      if (item.productId) product = this.getProductById(item.productId);
      if (!product && item.barcode) product = this.getProductById(item.barcode);

      if (!product) {
        throw new Error(`Tovar topilmadi (productId: ${item.productId || 'noma\'lum'}, barcode: ${item.barcode || 'noma\'lum'})`);
      }

      const unitPrice = Number(item.unitPrice || product.sellingPrice);
      const unitCost = Number(product.purchasePrice || product.costPrice || 0);

      const itemTotalRevenue = roundMoney(unitPrice * qty, saleCurrency);
      const itemTotalCost = roundMoney(unitCost * qty, saleCurrency);
      const itemProfit = roundMoney(itemTotalRevenue - itemTotalCost, saleCurrency);

      totalRevenue = roundMoney(totalRevenue + itemTotalRevenue, saleCurrency);
      totalCost = roundMoney(totalCost + itemTotalCost, saleCurrency);

      // Decrement stock
      product.stock -= qty;

      const mov: StockMovement = {
        id: `mov-${crypto.randomUUID()}`,
        type: 'chiqim',
        productId: product.id,
        productName: product.name,
        category: product.category,
        quantity: qty,
        ...(saleCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        unitCost,
        unitPrice,
        discountAmount: 0,
        totalCost: itemTotalCost,
        totalRevenue: itemTotalRevenue,
        profit: itemProfit,
        timestamp,
        paymentMethod,
        counterparty: customerName,
        customerPhone,
        customerAddress: salePayload.customerAddress || '',
        receiptNumber,
        batchSaleId,
        notes: salePayload.notes || ''
        ,employeeId: salePayload.employeeId
        ,employeeName: salePayload.employeeName
      };

      movements.push(mov);
      this.state.movements.unshift(mov);
    }

    // Chegirma, to'langan qism va qarzni barcha qatorlarga aniq taqsimlaymiz.
    const grossLines = movements.map(movement => movement.totalRevenue);
    const grossRevenue = roundMoney(grossLines.reduce((sum, amount) => sum + amount, 0), saleCurrency);
    const defaultPaid = paymentMethod === 'nasiya' ? 0 : roundMoney(Math.max(0, grossRevenue - discount), saleCurrency);
    const accounting = saleAccounting(grossLines, salePayload.paidNow ?? defaultPaid, discount, saleCurrency);
    movements.forEach((movement, index) => {
      const line = accounting.lines[index];
      movement.discountAmount = line.discount;
      movement.totalRevenue = line.revenue;
      movement.paidAmount = line.paid;
      movement.debtRemaining = line.debt;
      movement.previousCustomerDebt = previousCustomerDebt;
      movement.customerTotalDebt = roundMoney(previousCustomerDebt + accounting.remaining, saleCurrency);
      movement.paymentMethod = accounting.remaining > 0 ? 'nasiya' : paymentMethod;
      movement.profit = roundMoney(movement.totalRevenue - movement.totalCost, saleCurrency);
    });
    if (isSplit) {
      const parts = allocateSplitPayment(movements.map(movement => movement.totalRevenue), Number(salePayload.cashPart), saleCurrency);
      movements.forEach((movement, index) => { movement.paymentMethod = 'aralash'; movement.paymentParts = parts[index]; });
    }
    totalRevenue = accounting.total;
    const totalProfit = roundMoney(totalRevenue - totalCost, saleCurrency);

    let debtRecord: DebtRecord | undefined;
    if (accounting.remaining > 0) {
      debtRecord = {
        id: `debt-${crypto.randomUUID()}`,
        movementId: movements[0]?.id,
        customerName,
        customerPhone: customerPhone || '+998',
        ...(saleCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        totalDebt: totalRevenue,
        paidAmount: accounting.paid,
        remainingAmount: accounting.remaining,
        dueDate: '',
        createdAt: timestamp,
        status: accounting.paid > 0 ? 'qisman_tolandi' : 'faol',
        notes: `Chek raqami: ${receiptNumber}. ${salePayload.notes || ''}`.trim(),
        paymentHistory: accounting.paid > 0 ? [{ date: timestamp, amount: accounting.paid, method: 'naqd' }] : []
      };
      // Mijozning oldingi ortiqcha to'lovi (haqqi) yangi nasiyadan ayriladi.
      debtRecord = applyCustomerCredit(this.state.debts, debtRecord, timestamp);
      this.state.debts.unshift(debtRecord);
    }

    this.state.lastUpdated = timestamp;
    this.scheduleSave();

    return {
      receiptNumber,
      totalRevenue,
      totalCost,
      totalProfit,
      movements,
      debtRecord
    };
  }

  public recordWorkerKirim(
    groups: { paidAmount: number; items: Parameters<DataStore['recordKirim']>[0]['items'] }[],
    details: { supplier: string; supplierPhone: string; notes: string; dueDate: string }
  ): void {
    const backup = structuredClone(this.state);
    try {
      for (const group of groups) {
        if (!group.items.length || !Number.isFinite(group.paidAmount) || group.paidAmount < 0) {
          throw new Error('Kirim to‘lovi yoki tovarlar noto‘g‘ri.');
        }
        for (const item of group.items) {
          if (!this.state.products.some((product) => product.id === item.productId) ||
              !Number.isSafeInteger(item.quantity) || item.quantity < 1 ||
              !Number.isFinite(item.unitCost) || item.unitCost <= 0 ||
              !Number.isFinite(item.sellingPrice) || item.sellingPrice! <= 0 ||
              (item.wholesalePrice !== undefined && (!Number.isFinite(item.wholesalePrice) || item.wholesalePrice < 0))) {
            throw new Error('Tovar, miqdor yoki narx noto‘g‘ri.');
          }
        }
        this.recordKirim({ ...details, items: group.items, isDebt: true, paidAmount: group.paidAmount }, false);
      }
      this.saveDatabaseSync(this.state, true);
    } catch (error) {
      this.state = backup;
      throw error;
    }
  }

  public recordKirim(kirimPayload: {
    supplier?: string;
    supplierPhone?: string;
    isDebt?: boolean;
    dueDate?: string;
    paidAmount?: number;
    notes?: string;
    items: Array<{
      productId?: string;
      barcode?: string;
      name?: string;
      category?: string;
      brand?: string;
      quantity: number;
      unitCost: number;
      sellingPrice?: number;
      wholesalePrice?: number;
      currency?: Currency;
    }>;
  }, scheduleSave = true): {
    success: boolean;
    totalCost: number;
    movements: StockMovement[];
    supplierDebt?: SupplierDebtRecord;
  } {
    const timestamp = new Date().toISOString();
    const supplier = (kirimPayload.supplier || 'Ulgurji Ta\'minotchi').trim();
    let totalKirimCost = 0;
    const movements: StockMovement[] = [];
    const itemNames: string[] = [];

    const findKirimProduct = (item: (typeof kirimPayload.items)[number]): Product | undefined => {
      let found: Product | undefined;
      if (item.productId) found = this.state.products.find(p => p.id === item.productId);
      if (!found && item.barcode) found = this.getProductById(item.barcode);
      if (!found && item.name) found = this.state.products.find(p => p.name.toLowerCase() === item.name?.toLowerCase());
      return found;
    };
    // Valyuta tovarning birinchi kirimida belgilanadi va o'zgarmaydi; bitta kirimda bitta valyuta.
    // Hammasi yozishdan oldin tekshiriladi, shunda xato bo'lsa yarim kirim qolmaydi.
    const batchCurrencies = new Set<Currency>();
    for (const item of kirimPayload.items) {
      const existing = findKirimProduct(item);
      if (existing && item.currency !== undefined && currencyOf(existing) !== currencyOf({ currency: item.currency })) {
        throw new Error(`${existing.name}: tovar valyutasi o'zgarmaydi. Boshqa valyutada kirim uchun yangi tovar yarating.`);
      }
      if (item.name !== undefined && (typeof item.name !== 'string' || !item.name.trim())) {
        throw new Error('Tovar nomini kiriting.');
      }
      if (item.category !== undefined && (typeof item.category !== 'string' || !item.category.trim())) {
        throw new Error('Tovar katalogini tanlang.');
      }
      batchCurrencies.add(existing ? currencyOf(existing) : currencyOf({ currency: item.currency, category: item.category }));
    }
    if (batchCurrencies.size > 1) throw new Error("Bitta kirimda faqat bitta valyuta bo'lishi mumkin.");
    const batchCurrency: Currency = batchCurrencies.has('USD') ? 'USD' : 'UZS';

    for (const item of kirimPayload.items) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const unitCost = Number(item.unitCost || 0);
      const sellingPrice = Number(item.sellingPrice || (batchCurrency === 'USD' ? roundMoney(unitCost * 1.5, 'USD') : Math.round((unitCost * 1.5) / 1000) * 1000));
      const wholesalePrice = Number(item.wholesalePrice || (batchCurrency === 'USD' ? roundMoney(sellingPrice * 0.82, 'USD') : Math.round((sellingPrice * 0.82) / 1000) * 1000));

      let product: Product | undefined = findKirimProduct(item);

      if (product) {
        if (item.name !== undefined) product.name = item.name.trim();
        if (item.category !== undefined) product.category = item.category.trim();
        product.stock += qty;
        product.purchasePrice = unitCost;
        product.costPrice = unitCost;
        if (item.sellingPrice) product.sellingPrice = sellingPrice;
        if (item.wholesalePrice) product.wholesalePrice = wholesalePrice;
      } else {
        const newProduct: Product = {
          id: `prod-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name: item.name || `Aksessuar (${item.barcode || 'yangi'})`,
          category: item.category || 'Boshqa',
          brand: item.brand || 'Universal',
          barcode: item.barcode || String(478000 + this.state.products.length + 1),
          ...(batchCurrency === 'USD' ? { currency: 'USD' as const } : {}),
          purchasePrice: unitCost,
          costPrice: unitCost,
          wholesalePrice,
          sellingPrice,
          stock: qty,
          minStockAlert: 5
        };
        product = newProduct;
        this.state.products.push(newProduct);
      }

      const itemCostTotal = roundMoney(unitCost * qty, batchCurrency);
      totalKirimCost = roundMoney(totalKirimCost + itemCostTotal, batchCurrency);
      itemNames.push(`${product.name} (${qty} dona)`);

      const mov: StockMovement = {
        id: `mov-${crypto.randomUUID()}`,
        type: 'kirim',
        ...(batchCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        productId: product.id,
        productName: product.name,
        category: product.category,
        quantity: qty,
        unitCost,
        unitPrice: unitCost,
        totalCost: itemCostTotal,
        totalRevenue: itemCostTotal,
        profit: 0,
        timestamp,
        counterparty: supplier,
        notes: kirimPayload.notes
      };

      movements.push(mov);
      this.state.movements.unshift(mov);
    }

    let supplierDebt: SupplierDebtRecord | undefined;
    const paidAmount = roundMoney(Math.min(totalKirimCost, kirimPayload.paidAmount ?? 0), batchCurrency);
    const remainingAmount = roundMoney(totalKirimCost - paidAmount, batchCurrency);
    if (kirimPayload.isDebt && remainingAmount > 0) {
      supplierDebt = {
        id: `sdebt-${crypto.randomUUID()}`,
        supplierName: supplier,
        supplierPhone: kirimPayload.supplierPhone || '',
        ...(batchCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        productSummary: itemNames.slice(0, 5).join(', ') + (itemNames.length > 5 ? ` va yana ${itemNames.length - 5} ta tovar` : ''),
        totalDebt: totalKirimCost,
        paidAmount,
        remainingAmount,
        dueDate: kirimPayload.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        createdAt: timestamp,
        status: paidAmount > 0 ? 'qisman_tolandi' : 'faol',
        notes: kirimPayload.notes,
        paymentHistory: []
      };
      this.state.supplierDebts.unshift(supplierDebt);
    }

    this.state.lastUpdated = timestamp;
    if (scheduleSave) this.scheduleSave();

    return {
      success: true,
      totalCost: totalKirimCost,
      movements,
      supplierDebt
    };
  }

  // --- Movements & Debts ---
  public getMovements(limit = 50, type?: string): StockMovement[] {
    let list = this.state.movements;
    if (type) {
      list = list.filter(m => m.type === type);
    }
    return list.slice(0, Math.min(200, limit));
  }


  /** Qaytarish uchun sotuvlarni qidiradi (tannarx/foyda maydonlarisiz). Ishchi faqat 7 kunlik oynani ko'radi. */
  public searchReturnableSales(query: string, user: AuthUser, filters: { date?: string; productId?: string } = {}): ReturnableSale[] {
    const today = tashkentDate();
    const tokens = normalizeName(query).split(' ').filter(Boolean);
    const groups = new Map<string, ReturnableSale>();
    for (const m of this.state.movements) {
      if (m.type !== 'chiqim' || m.isReturn) continue;
      const within = isWithinWorkerWindow(m.timestamp, today);
      if (user.role === 'worker' && !within) continue;
      if (filters.date && tashkentDate(m.timestamp) !== filters.date) continue;
      const key = m.batchSaleId || m.receiptNumber || m.id;
      const returned = returnedQuantity(this.state.movements, m.id);
      const group = groups.get(key) || { key, currency: currencyOf(m), receiptNumber: m.receiptNumber || '', timestamp: m.timestamp, customerName: m.counterparty, customerPhone: m.customerPhone, employeeName: m.employeeName || '', paymentMethod: m.paymentMethod, withinWorkerWindow: within, lines: [] };
      group.lines.push({ movementId: m.id, productId: m.productId, productName: m.productName, soldQuantity: m.quantity, returnedQuantity: returned, returnableQuantity: Math.max(0, m.quantity - returned), unitRefund: refundAmount(m, 1), lineTotal: m.totalRevenue });
      groups.set(key, group);
    }
    return [...groups.values()].filter(group => {
      if (filters.productId && !group.lines.some(l => l.productId === filters.productId)) return false;
      const text = normalizeName(`${group.receiptNumber} ${group.customerName} ${group.lines.map(l => l.productName).join(' ')}`);
      return tokens.every(token => text.includes(token));
    }).sort((a,b) => b.timestamp.localeCompare(a.timestamp)).slice(0,100);
  }

  /** Tovar qaytarish (vazvrat). Hammasi tekshiriladi, keyin bitta yozuv. */
  public recordReturn(input: {
    requestId?: string;
    lines: Array<{ movementId: string; quantity: number }>;
    reason: string;
    refundMethod: 'naqd' | 'click_payme' | 'uzum' | 'nasiya';
    /** Nasiyaga qaytarishda: qaysi mijozning qarzidan ayirish (shu mijozning istalgan nasiyasi id'si). */
    debtTargetId?: string;
    restoreStock?: boolean;
    notes?: string;
    user: AuthUser;
    ownerApprovedBy?: string;
  }): { receiptNumber: string; totalRefund: number; movements: StockMovement[]; debtReduced: number; customerName: string; currency: Currency } {
    const requestId = input.requestId?.trim().slice(0,100);
    if (requestId) {
      const previous = this.state.movements.filter(m => m.type === 'vazvrat' && m.returnRequestId === requestId && m.employeeId === input.user.id);
      if (previous.length) {
        const totalRefund = previous.reduce((s,m) => s+m.totalRevenue,0);
        return { receiptNumber: previous[0].receiptNumber || '', totalRefund, movements: previous, debtReduced: previous[0].paymentMethod === 'nasiya' ? totalRefund : 0, customerName: previous[0].counterparty, currency: currencyOf(previous[0]) };
      }
    }
    const reason = String(input.reason || '').trim();
    if (reason.length < 3) throw new Error("Qaytarish sababi kamida 3 ta belgidan iborat bo'lishi kerak.");
    if (!['naqd', 'click_payme', 'uzum', 'nasiya'].includes(input.refundMethod)) throw new Error("Qaytarish usuli noto'g'ri.");
    const merged = new Map<string, number>();
    for (const line of Array.isArray(input.lines) ? input.lines : []) {
      const qty = Math.floor(Number(line?.quantity));
      if (!line?.movementId || !Number.isFinite(qty) || qty < 1) throw new Error("Qaytariladigan miqdor kamida 1 bo'lishi kerak.");
      merged.set(line.movementId, (merged.get(line.movementId) || 0) + qty);
    }
    if (merged.size === 0) throw new Error("Qaytarish uchun kamida bitta tovar tanlang.");
    if (merged.size > 30) throw new Error("Bir martada 30 tadan ortiq qator qaytarib bo'lmaydi.");

    const today = tashkentDate();
    const prepared: Array<{ original: StockMovement; quantity: number; refund: number }> = [];
    for (const [movementId, quantity] of merged) {
      const original = this.state.movements.find(m => m.id === movementId && m.type === 'chiqim' && !m.isReturn);
      if (!original) throw new Error("Asl sotuv topilmadi. Qaytarish faqat sotilgan tovarga mumkin.");
      const available = returnableQuantity(original, this.state.movements);
      if (quantity > available) throw new Error(`${original.productName}: qaytarish mumkin bo'lgan miqdor ${available} dona (so'ralgan ${quantity}).`);
      if (input.user.role === 'worker' && !input.ownerApprovedBy && !isWithinWorkerWindow(original.timestamp, today)) throw new OwnerApprovalRequiredError();
      prepared.push({ original, quantity, refund: refundAmount(original, quantity) });
    }

    const returnCurrencies = new Set(prepared.map(item => currencyOf(item.original)));
    if (returnCurrencies.size > 1) throw new Error("Bitta qaytarishda faqat bitta valyutadagi tovarlar bo'lishi mumkin.");
    const returnCurrency: Currency = returnCurrencies.has('USD') ? 'USD' : 'UZS';
    const moneyLabel = (value: number) => (returnCurrency === 'USD' ? `$${value}` : `${value} so'm`);
    const customerName = prepared[0].original.counterparty;
    if (prepared.some(item => !sameCustomer(item.original.counterparty, item.original.customerPhone, customerName, prepared[0].original.customerPhone))) {
      throw new Error('Bitta qaytarishda faqat bitta mijozning tovarlari bo‘lishi mumkin.');
    }
    const totalRefund = roundMoney(prepared.reduce((sum, item) => sum + item.refund, 0), returnCurrency);
    const nowIso = new Date().toISOString();
    const receiptNumber = `VZV-${nowIso.slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    let debtReduced = 0;
    let nextDebts: DebtRecord[] | undefined;
    if (input.refundMethod === 'nasiya') {
      const customerPhone = prepared[0].original.customerPhone;
      if (prepared.some(item => !sameCustomer(item.original.counterparty, item.original.customerPhone, customerName, customerPhone))) throw new Error("Nasiyaga qaytarish faqat bitta mijozning sotuvlari uchun mumkin.");
      const refundGroups = new Map<string, typeof prepared>();
      for (const item of prepared) {
        const key = item.original.batchSaleId || item.original.id;
        refundGroups.set(key,[...(refundGroups.get(key)||[]),item]);
      }
      nextDebts = this.state.debts;
      const actorRef = { id: input.user.id, name: input.user.name };
      // Rahbar/kassir boshqa mijozni tanlagan bo'lsa: butun summa o'sha mijozning jami qarzidan ayriladi.
      const target = input.debtTargetId ? this.state.debts.find(d => d.id === input.debtTargetId) : undefined;
      if (input.debtTargetId && !target) throw new Error('Tanlangan mijozning nasiyasi topilmadi.');
      if (target && currencyOf(target) !== returnCurrency) throw new Error("Tanlangan mijozning qarzi boshqa valyutada.");
      if (target) refundGroups.clear();
      if (target) {
        const res = applyRefundToDebts(nextDebts, target.customerName, target.customerPhone, totalRefund, receiptNumber, nowIso, actorRef, returnCurrency);
        if (res.applied < totalRefund) throw new Error(`${target.customerName}: jami ochiq qarzi ${moneyLabel(res.applied)}, qaytarish ${moneyLabel(totalRefund)}. Ortig'ini naqd yoki Click orqali qaytaring.`);
        nextDebts = res.debts;
        debtReduced = res.applied;
      }
      for (const items of refundGroups.values()) {
        const original = items[0].original;
        const saleIds = new Set(this.state.movements.filter(m => m.type === 'chiqim' && (original.batchSaleId ? m.batchSaleId === original.batchSaleId : m.id === original.id)).map(m => m.id));
        const linkedDebts = nextDebts.filter(d => d.movementId && saleIds.has(d.movementId));
        const groupRefund = roundMoney(items.reduce((n,i)=>n+i.refund,0),returnCurrency);
        const actor = actorRef;
        // Avval shu xaridning o'z nasiyasidan ayiriladi. Nasiya chekka bog'langani uchun ism
        // keyin o'zgartirilgan bo'lsa ham (Hojiakbar → Xojiakbar) o'sha nasiya olinadi.
        const owner = linkedDebts[0] ? { name: linkedDebts[0].customerName, phone: linkedDebts[0].customerPhone } : { name: customerName, phone: customerPhone };
        const result = applyRefundToDebts(linkedDebts, owner.name, owner.phone, groupRefund, receiptNumber, nowIso, actor, returnCurrency);
        let changed = new Map(result.debts.map(d => [d.id,d]));
        nextDebts = nextDebts.map(d => changed.get(d.id) || d);
        let applied = result.applied;
        // Shu xaridning qarzi to'lab bo'lingan bo'lsa (mijoz to'lovi eng eski qarzdan yopiladi),
        // qolgani mijozning JAMI qarzidan ayiriladi — hisob mijoz bo'yicha yuritiladi.
        if (applied < groupRefund) {
          const rest = applyRefundToDebts(nextDebts, owner.name, owner.phone, roundMoney(groupRefund - applied, returnCurrency), receiptNumber, nowIso, actor, returnCurrency);
          changed = new Map(rest.debts.map(d => [d.id,d]));
          nextDebts = nextDebts.map(d => changed.get(d.id) || d);
          applied = roundMoney(applied + rest.applied, returnCurrency);
        }
        if (applied < groupRefund) {
          throw new Error(`${owner.name}: mijozning jami ochiq qarzi ${moneyLabel(applied)}, qaytarish ${moneyLabel(groupRefund)}. Qarzdan ortiq qismini "Kassadan naqd" yoki Click orqali qaytaring.`);
        }
        debtReduced = roundMoney(debtReduced + applied,returnCurrency);
      }
    }

    const restoreStock = input.restoreStock !== false;
    const batchSaleId = `vazvrat-batch-${Date.now()}`;
    const created: StockMovement[] = [];
    prepared.forEach(({ original, quantity, refund }, index) => {
      const totalCost = roundMoney(original.unitCost * quantity, returnCurrency);
      const movement: StockMovement = {
        id: `vazvrat-${Date.now()}-${index}-${crypto.randomBytes(3).toString('hex')}`,
        returnRequestId: requestId,
        type: 'vazvrat', productId: original.productId, productName: original.productName, category: original.category,
        ...(returnCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        quantity, unitCost: original.unitCost, unitPrice: roundMoney(refund / quantity, returnCurrency), totalCost, totalRevenue: refund, profit: roundMoney(refund - totalCost, returnCurrency),
        timestamp: nowIso, paymentMethod: input.refundMethod, counterparty: original.counterparty, customerPhone: original.customerPhone,
        receiptNumber, batchSaleId, isReturn: true, returnReason: reason, originalMovementId: original.id,
        notes: [input.notes?.trim(), restoreStock ? '' : 'Yaroqsiz: omborga qaytarilmadi', `Asl chek: ${original.receiptNumber || original.id}`].filter(Boolean).join(' | '),
        employeeId: input.user.id, employeeName: input.user.name,
        approvedByName: input.ownerApprovedBy
      };
      const product = this.getProductById(original.productId);
      if (restoreStock && product) product.stock += quantity;
      created.push(movement);
    });
    this.state.movements.unshift(...created.slice().reverse());
    if (nextDebts) this.state.debts = nextDebts;
    this.state.lastUpdated = nowIso;
    this.scheduleSave();
    return { receiptNumber, totalRefund, movements: created, debtReduced, customerName, currency: returnCurrency };
  }

  /** Ishchi uchun nasiya qidiruvi: faqat so'ralgan mijozlar, minimal maydonlar. */
  public lookupDebts(query: string): Array<{ id: string; customerName: string; phoneTail: string; currency?: Currency; remainingAmount: number; totalDebt: number; dueDate: string; status: DebtRecord['status']; recentPayments: Array<{ date: string; amount: number; method: string }> }> {
    const normalized = normalizeName(query);
    const tokens = normalized.split(' ').filter(Boolean);
    if (tokens.length === 0 || normalized.length < 2) return [];
    return this.state.debts
      .filter(debt => debt.status !== 'yopildi' && debt.remainingAmount > 0)
      .filter(debt => { const text = normalizeName(`${debt.customerName} ${debt.customerPhone}`); return tokens.every(token => text.includes(token)); })
      .slice(0, 10)
      .map(debt => ({
        id: debt.id, customerName: debt.customerName, phoneTail: (debt.customerPhone || '').replace(/\D/g, '').slice(-4),
        currency: debt.currency, remainingAmount: debt.remainingAmount, totalDebt: debt.totalDebt, dueDate: debt.dueDate, status: debt.status,
        recentPayments: (debt.paymentHistory || []).slice(-3).reverse().map(payment => ({ date: payment.date, amount: payment.amount, method: payment.method }))
      }));
  }

  /**
   * Kassir uchun: mijoz bo'yicha nasiya hisobi (jami qoldiq, nima olgani, to'lovlari).
   * Tannarx/foyda berilmaydi; telefon faqat oxirgi 4 raqam.
   */
  public lookupCustomerLedgers(query: string): Array<Omit<CustomerLedger, 'phone'> & { phoneTail: string }> {
    const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
    if (!tokens.length || normalizeSearchText(query).length < 2) return [];
    const debts = this.state.debts.filter(d => !d.cancelledAt);
    const keyOf = customerResolver(debts);
    const seen = new Set<string>();
    const result: Array<Omit<CustomerLedger, 'phone'> & { phoneTail: string }> = [];
    for (const debt of debts) {
      if (debt.status === 'yopildi' || debt.remainingAmount <= 0) continue;
      const text = normalizeSearchText(`${debt.customerName} ${(debt.customerPhone || '').replace(/\D/g, '')}`);
      if (!tokens.every(t => text.includes(t))) continue;
      const currency = currencyOf(debt);
      const key = `${keyOf(debt.customerName, debt.customerPhone)}|${currency}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ledger = customerLedger(debts, this.state.movements, debt.customerName, debt.customerPhone, currency);
      if (!ledger) continue;
      const { phone, ...rest } = ledger;
      result.push({ ...rest, phoneTail: (phone || '').replace(/\D/g, '').slice(-4) });
      if (result.length >= 10) break;
    }
    return result;
  }

  public getDebts(status?: string): DebtRecord[] {
    if (status) {
      return this.state.debts.filter(d => d.status === status);
    }
    return this.state.debts;
  }

  public recordDebtPayment(debtId: string, amount: number, method: 'naqd' | 'click_payme' = 'naqd', actor?: { id?: string; name?: string }, at = new Date().toISOString()): DebtRecord {
    const debt = this.state.debts.find(d => d.id === debtId);
    if (!debt) {
      throw new Error(`Nasiya yozuvi topilmadi (ID: ${debtId})`);
    }
    if (method !== 'naqd' && method !== 'click_payme') throw new Error("To'lov usuli faqat 'naqd' yoki 'click_payme' bo'lishi mumkin.");
    if (debt.status === 'yopildi' || debt.remainingAmount <= 0) throw new Error('Bu nasiya allaqachon yopilgan.');

    const debtCurrency = currencyOf(debt);
    const payAmount = roundMoney(Number(amount), debtCurrency);
    if (!Number.isFinite(payAmount) || payAmount < (debtCurrency === 'USD' ? 0.01 : 1)) throw new Error("To'lov summasi musbat son bo'lishi kerak.");
    if (payAmount > debt.remainingAmount) throw new Error(`To'lov qarz qoldig'idan ko'p: qoldiq ${debtCurrency === 'USD' ? `$${debt.remainingAmount}` : `${debt.remainingAmount} so'm`}.`);
    debt.paidAmount = roundMoney(debt.paidAmount + payAmount, debtCurrency);
    debt.remainingAmount = Math.max(0, roundMoney(debt.totalDebt - debt.paidAmount, debtCurrency));
    debt.status = debt.remainingAmount <= 0 ? 'yopildi' : 'qisman_tolandi';

    if (!debt.paymentHistory) debt.paymentHistory = [];
    debt.paymentHistory.push({
      date: at,
      amount: payAmount,
      method,
      employeeId: actor?.id,
      employeeName: actor?.name
    });

    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return debt;
  }

  /** Mijoz bergan umumiy summani uning faol nasiyalariga eng eskisidan boshlab taqsimlaydi. */
  public recordCustomerPayment(
    input: { name: string; phone?: string; currency?: Currency; amount: number; method?: 'naqd' | 'click_payme'; debtId?: string },
    actor?: { id?: string; name?: string }
  ): { applied: number; leftover: number; credit: number; debts: DebtRecord[] } {
    // Kassir mijozni nasiyalaridan biri orqali ko'rsatadi (to'liq telefon unga berilmaydi).
    if (input.debtId) {
      const ref = this.state.debts.find(d => d.id === input.debtId);
      if (!ref) throw new Error('Nasiya topilmadi.');
      input = { ...input, name: ref.customerName, phone: ref.customerPhone, currency: currencyOf(ref) };
    }
    const currency: Currency = input.currency === 'USD' ? 'USD' : 'UZS';
    const method = input.method === 'click_payme' ? 'click_payme' : 'naqd';
    if (!String(input.name || '').trim()) throw new Error('Mijoz ismi kerak.');
    const plan = planCustomerPayment(this.state.debts, String(input.name), input.phone, currency, Number(input.amount));
    if (plan.applied <= 0) throw new Error(plan.totalRemaining <= 0 ? "Bu mijozning ochiq nasiyasi yo'q." : "To'lov summasi musbat son bo'lishi kerak.");
    // Bitta to'lovning barcha qismlari bir xil vaqt bilan yoziladi: hisobotda bitta to'lov bo'lib ko'rinadi.
    const at = new Date().toISOString();
    const changed = plan.allocations.map(a => this.recordDebtPayment(a.debtId, a.amount, method, actor, at));
    // Qarzdan ortiq berilgan pul qaytarilmaydi: mijoz haqqi bo'lib qoladi va keyingi nasiyasidan ayriladi.
    if (plan.leftover > 0) {
      const ref = changed[0];
      const id = `debt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      this.state.debts.unshift(makeCustomerCredit({
        id, customerName: ref.customerName, customerPhone: ref.customerPhone, currency, amount: plan.leftover,
        method, nowIso: at, actor
      }));
      this.state.lastUpdated = new Date().toISOString();
      this.scheduleSave();
    }
    const credit = changed.length ? customerCreditBalance(this.state.debts, changed[0].customerName, changed[0].customerPhone, currency) : 0;
    return { applied: plan.applied, leftover: plan.leftover, credit, debts: changed };
  }

  /** Savdosiz (qo'lda) nasiya yozuvi. Xodimlar ham kirita oladi; mijoz bazaga eslab qolinadi. */
  public addManualDebt(
    input: { customerName: string; customerPhone?: string; totalDebt: number; paidAmount?: number; dueDate?: string; notes?: string; currency?: Currency; initialMethod?: 'naqd' | 'click_payme' },
    actor?: { id?: string; name?: string }
  ): DebtRecord {
    const name = String(input.customerName || '').trim();
    if (!name) throw new Error('Mijoz ismi kerak.');
    const currency: Currency = input.currency === 'USD' ? 'USD' : 'UZS';
    const total = roundMoney(Number(input.totalDebt), currency);
    const paid = roundMoney(Number(input.paidAmount || 0), currency);
    if (!Number.isFinite(total) || total <= 0) throw new Error('Nasiya summasi musbat bo\'lishi kerak.');
    if (!Number.isFinite(paid) || paid < 0 || paid > total) throw new Error('Boshlang\'ich to\'lov nasiya summasidan katta bo\'lishi mumkin emas.');
    const now = new Date().toISOString();
    const remaining = roundMoney(total - paid, currency);
    const id = `debt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const debt: DebtRecord = {
      id,
      movementId: `manual-${id}`,
      currency,
      customerName: name,
      customerPhone: this.resolveCustomerPhone(name, input.customerPhone),
      totalDebt: total,
      paidAmount: paid,
      remainingAmount: remaining,
      dueDate: String(input.dueDate || ''),
      createdAt: now,
      status: remaining <= 0 ? 'yopildi' : paid > 0 ? 'qisman_tolandi' : 'faol',
      notes: String(input.notes || '').trim() || "Qo'lda kiritilgan nasiya",
      createdByName: actor?.name,
      paymentHistory: paid > 0 ? [{ date: now, amount: paid, method: input.initialMethod === 'click_payme' ? 'click_payme' : 'naqd', employeeId: actor?.id, employeeName: actor?.name }] : []
    };
    const withCredit = applyCustomerCredit(this.state.debts, debt, now);
    this.state.debts.unshift(withCredit);
    this.rememberSaleCustomer(name, withCredit.customerPhone);
    this.state.lastUpdated = now;
    this.scheduleSave();
    return withCredit;
  }

  // --- Online Orders (Telegram Mini App / Online Store) ---
  public getOnlineOrders(limit = 100, status?: string): OnlineOrder[] {
    let list = this.state.onlineOrders || [];
    if (status) {
      list = list.filter(o => o.status === status);
    }
    return list.slice(0, limit);
  }

  public getUnprintedOnlineOrders(): OnlineOrder[] {
    const list = this.state.onlineOrders || [];
    return list.filter(o => !o.isPrinted && o.status !== 'bekor_qilindi');
  }

  public markOnlineOrderPrinted(id: string): OnlineOrder | undefined {
    const order = (this.state.onlineOrders || []).find(o => o.id === id);
    if (order) {
      order.isPrinted = true;
      order.printedAt = new Date().toISOString();
      if (order.status === 'yangi') {
        order.status = 'chiqarildi';
      }
      this.state.lastUpdated = new Date().toISOString();
      this.scheduleSave();
    }
    return order;
  }

  public updateOnlineOrderStatus(id: string, status: OnlineOrderStatus): OnlineOrder | undefined {
    const order = (this.state.onlineOrders || []).find(o => o.id === id);
    if (order) {
      order.status = status;
      this.state.lastUpdated = new Date().toISOString();
      this.scheduleSave();
    }
    return order;
  }

  public recordOnlineOrder(payload: TelegramMiniAppOrderPayload): {
    order: OnlineOrder;
    receipt: SaleReceiptData;
    movements: StockMovement[];
  } {
    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      throw new Error("Buyurtma uchun kamida 1 ta tovar tanlanishi shart");
    }
    if (payload.items.length > 100) throw new Error("Buyurtmada 100 tadan ortiq tovar qatori bo‘lishi mumkin emas.");
    // Onlayn do'kon faqat so'mda ishlaydi. Tekshiruv hech narsa yozilmasdan oldin bajariladi.
    const hasUsdItem = payload.items.some(item => {
      const found = (item.productId && this.getProductById(item.productId)) || (item.barcode && this.getProductById(item.barcode)) || undefined;
      return !!found && currencyOf(found) === 'USD';
    });
    if (hasUsdItem) throw new Error("Dollarli tovarlar onlayn buyurtmada mavjud emas. Do'konga murojaat qiling.");

    const timestamp = new Date().toISOString();
    const orderId = `ord-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const orderNumber = `TMA-${timestamp.slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const receiptNumber = `CHK-TMA-${timestamp.slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;
    const batchSaleId = `batch-online-${Date.now()}`;

    const orderItems: OnlineOrderItem[] = [];
    const movements: StockMovement[] = [];
    let subtotal = 0;
    let totalCost = 0;

    // Resolve and validate the full cart before changing stock or writing movements.
    const preparedItems = payload.items.map(item => {
      const qty = Number(item.quantity);
      if (!Number.isSafeInteger(qty) || qty < 1 || qty > 1000) {
        throw new Error("Tovar miqdori 1 dan 1000 gacha butun son bo‘lishi kerak.");
      }
      let product: Product | undefined;
      if (item.productId) product = this.getProductById(item.productId);
      if (!product && item.barcode) product = this.getProductById(item.barcode);
      if (!product && item.productName) {
        const normalizedName = item.productName.toLowerCase().trim();
        const sameName = this.state.products.filter(p =>
          p.name.toLowerCase().trim() === normalizedName &&
          (!item.category || p.category.toLowerCase().trim() === item.category.toLowerCase().trim())
        );
        if (sameName.length === 1) product = sameName[0];
      }
      if (!product) throw new Error("Savatdagi tovar eskirgan. Mini App'ni yangilang va tovarni qayta tanlang.");
      if (currencyOf(product) !== 'UZS') throw new Error("Dollarli tovarlar onlayn buyurtmada mavjud emas. Do'konga murojaat qiling.");
        if (!Number.isFinite(miniAppPrice(product)) || miniAppPrice(product) <= 0) throw new Error(`“${product.name}” uchun sotish narxi belgilanmagan.`);
      return { product, qty };
    });
    const requestedByProduct = new Map<string, number>();
    for (const { product, qty } of preparedItems) {
      requestedByProduct.set(product.id, (requestedByProduct.get(product.id) || 0) + qty);
    }
    for (const [productId, requested] of requestedByProduct) {
      const product = this.getProductById(productId)!;
      if (!Number.isFinite(product.stock) || requested > product.stock) {
        throw new Error(`“${product.name}” uchun zaxira yetarli emas. Mavjud: ${Math.max(0, product.stock)} dona.`);
      }
    }

    for (const { product, qty } of preparedItems) {
      // Price is always sourced from the current server catalog.
        const unitPrice = miniAppPrice(product);
      const unitCost = Number(product.purchasePrice || product.costPrice || 0);
      const lineTotal = unitPrice * qty;
      const lineCost = unitCost * qty;
      const profit = lineTotal - lineCost;

      subtotal += lineTotal;
      totalCost += lineCost;

      // Decrement stock immediately in POS
      product.stock -= qty;

      orderItems.push({
        productId: product.id,
        productName: product.name,
        category: product.category,
        quantity: qty,
        unitPrice,
        totalPrice: lineTotal,
        barcode: product.barcode
      });

      // Create cashier movement
      const mov: StockMovement = {
        id: `mov-${crypto.randomUUID()}`,
        type: 'chiqim',
        productId: product.id,
        productName: product.name,
        category: product.category,
        quantity: qty,
        unitCost,
        unitPrice,
        totalCost: lineCost,
        totalRevenue: lineTotal,
        profit,
        timestamp,
        paymentMethod: payload.paymentMethod || 'naqd',
        counterparty: payload.customerName.trim() || 'Telegram Xaridor',
        customerPhone: payload.customerPhone.trim() || undefined,
        customerAddress: payload.customerAddress?.trim() || 'Telegram orqali buyurtma',
        receiptNumber,
        batchSaleId,
        notes: `[Telegram Mini App] Buyurtma #${orderNumber}. ${payload.notes ? `Izoh: ${payload.notes}` : ''}`.trim()
      };

      movements.push(mov);
      this.state.movements.unshift(mov);
    }

    const deliveryFee = payload.deliveryType === 'yetkazib_berish' ? 15000 : 0;
    const totalAmount = subtotal + deliveryFee;

    const newOrder: OnlineOrder = {
      id: orderId,
      orderNumber,
      receiptNumber,
      source: 'telegram_miniapp',
      status: 'yangi',
      createdAt: timestamp,
      customerName: (payload.customerName || 'Telegram Xaridor').trim(),
      customerPhone: (payload.customerPhone || '').trim(),
      customerAddress: (payload.customerAddress || '').trim(),
      telegramUserId: payload.telegramUserId,
      telegramUsername: payload.telegramUsername,
      paymentMethod: payload.paymentMethod || 'naqd',
      deliveryType: payload.deliveryType || 'olib_ketish',
      items: orderItems,
      subtotal,
      deliveryFee,
      totalAmount,
      notes: payload.notes || '',
      isPrinted: false
    };

    if (!this.state.onlineOrders) {
      this.state.onlineOrders = [];
    }
    this.state.onlineOrders.unshift(newOrder);

    // Prepare printable cashier receipt data
    const receipt: SaleReceiptData = {
      receiptNumber,
      date: timestamp,
      customerName: newOrder.customerName,
      customerPhone: newOrder.customerPhone || undefined,
      customerAddress: newOrder.customerAddress || (newOrder.deliveryType === 'olib_ketish' ? "Do'kondan olib ketish" : "Yetkazib berish"),
      paymentMethod: newOrder.paymentMethod,
      items: orderItems.map(item => ({
        id: item.productId,
        name: item.productName,
        category: item.category,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.totalPrice
      })),
      subtotal,
      total: totalAmount,
      notes: `Telegram Mini App #${orderNumber}. ${newOrder.notes ? `Izoh: ${newOrder.notes}` : ''}`.trim(),
      cashierName: "Online Kassa (Telegram)",
      showPrices: true
    };

    this.state.lastUpdated = timestamp;
    this.scheduleSave();

    return {
      order: newOrder,
      receipt,
      movements
    };
  }

  // --- Sync with frontend ---
  public syncFromClient(clientData: Partial<PosDatabaseState>): PosDatabaseState {
    if (Array.isArray(clientData.debts)) {
      clientData = { ...clientData, debts: protectDebtOwnership(clientData.debts, this.state.debts, [...this.state.movements, ...(clientData.movements || [])]) };
    }
    if (Array.isArray(clientData.products)) {
      const previousProducts = new Map(this.state.products.map(product => [product.id, product]));
      this.state.products = clientData.products.map(product => {
        const previous = previousProducts.get(product.id);
        // A stale or masked browser snapshot must not erase an established cost.
        if (previous && previous.purchasePrice > 0 && !(product.purchasePrice > 0)) {
          return { ...product, purchasePrice: previous.purchasePrice, costPrice: previous.purchasePrice };
        }
        return product;
      });
    }
    if (Array.isArray(clientData.movements)) {
      this.state.movements = removeDemoMovements(clientData.movements);
    }
    if (Array.isArray(clientData.debts)) {
      this.state.debts = removeDemoDebts(clientData.debts);
    }
    if (Array.isArray(clientData.supplierDebts)) {
      this.state.supplierDebts = removeDemoSupplierDebts(clientData.supplierDebts);
    }
    if (Array.isArray(clientData.onlineOrders)) {
      this.state.onlineOrders = clientData.onlineOrders;
    }
    if (Array.isArray(clientData.categories)) {
      this.state.categories = clientData.categories;
    }
    if (clientData.storeInfo) {
      this.state.storeInfo = withoutLegacyPin(clientData.storeInfo);
    }
    if (clientData.telegramConfig) {
      const server = this.getTelegramConfig();
      this.state.telegramConfig = {
        ...server,
        ...clientData.telegramConfig,
        // Jadval holatini faqat server yuritadi: brauzerdagi eski nusxa hisobotni qayta yubortirmasin.
        lastBackupDay: server.lastBackupDay,
        lastBackupAt: server.lastBackupAt,
        lastBackupError: server.lastBackupError,
        lastOwnerWeeklyCutoff: server.lastOwnerWeeklyCutoff,
        lastOwnerWeeklyError: server.lastOwnerWeeklyError
      };
    }

    this.state.lastUpdated = new Date().toISOString();
    this.scheduleSave();
    return this.state;
  }

  public importLegacyHistory(clientData: Pick<Partial<PosDatabaseState>, 'movements' | 'debts' | 'supplierDebts'>): {
    movementsAdded: number;
    debtsAdded: number;
    supplierDebtsAdded: number;
  } {
    // A fresh start must not re-import data left in an older browser.
    if (fs.existsSync(path.join(DATA_DIR, 'legacy-import.disabled'))) {
      return { movementsAdded: 0, debtsAdded: 0, supplierDebtsAdded: 0 };
    }

    const mergeById = <T extends { id: string }>(current: T[], incoming: T[] | undefined): number => {
      if (!Array.isArray(incoming)) return 0;
      const known = new Set(current.map(item => item.id));
      const additions = incoming.filter(item => item?.id && !known.has(item.id));
      current.unshift(...additions);
      return additions.length;
    };

    const result = {
      movementsAdded: mergeById(this.state.movements, clientData.movements),
      debtsAdded: mergeById(this.state.debts, clientData.debts),
      supplierDebtsAdded: mergeById(this.state.supplierDebts, clientData.supplierDebts)
    };
    if (result.movementsAdded || result.debtsAdded || result.supplierDebtsAdded) {
      this.state.lastUpdated = new Date().toISOString();
      this.scheduleSave();
    }
    return result;
  }
}

export const dataStore = new DataStore();
