/** Pul birligi. Maydon yo'q bo'lsa — so'm (eski ma'lumotlar). Dollar va so'm hech qachon o'girilmaydi va qo'shilmaydi. */
export type Currency = 'UZS' | 'USD';

export type MovementType = 'kirim' | 'chiqim' | 'spisaniye' | 'vazvrat';

export type PaymentMethod = 'naqd' | 'click_payme' | 'uzum' | 'nasiya' | 'aralash';

export type UserRole = 'owner' | 'worker' | 'technician';

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export type CashExpenseCategory = 'tushlik' | 'taminotchi' | 'transport' | 'boshqa';

export interface CashExpense {
  id: string;
  occurredAt: string;
  recipient: string;
  amount: number;
  reason: string;
  category: CashExpenseCategory;
  createdById: string;
  createdByName: string;
  cancelledAt?: string;
  cancelledById?: string;
  cancelledByName?: string;
  cancellationReason?: string;
}

export interface CashShift {
  /** 'store' — rahbarning umumiy do'kon kassasi; yo'q bo'lsa (eski yozuvlar) — xodimning shaxsiy smenasi. */
  cashScope?: 'store' | 'employee';
  id: string;
  businessDate: string;
  employeeId: string;
  employeeName: string;
  openingCash: number;
  cashRevenue: number;
  clickRevenue: number;
  uzumRevenue: number;
  debtRevenue: number;
  expenseTotal: number;
  refundTotal?: number;      // Smenada naqd qaytarilgan summa (kutilgan naqddan ayriladi)
  debtCashReceived?: number; // Smenada naqd qabul qilingan nasiya to'lovlari
  expectedCash: number;
  countedCash: number;
  difference: number;
  leftForNextDay: number;
  note?: string;
  closedAt: string;
  reopenedAt?: string;
  reopenedById?: string;
  reopenedByName?: string;
  reopenReason?: string;
}

export interface Product {
  currency?: Currency;
  id: string;
  name: string;
  category: string;
  brand: string;
  barcode: string;
  purchasePrice: number;  // Tan narxi (kelish narxi)
  costPrice?: number;     // Alias
  wholesalePrice?: number; // Optom (ulgurji) sotish narxi
  sellingPrice: number;   // Chakana sotish narxi
  stock: number;          // Ombordagi joriy qoldiq
  minStockAlert: number;  // Kam qolish chegarasi
}

export interface StockMovement {
  currency?: Currency;
  id: string;
  type: MovementType;     // 'kirim' (tovar kirdi) yoki 'chiqim' (tovar chiqdi / sotildi)
  productId: string;
  productName: string;
  category: string;
  quantity: number;
  unitCost: number;       // Tan narxi
  unitPrice: number;      // Sotish narxi (kirimda tan narxiga teng bo'lishi mumkin)
  priceType?: 'chakana' | 'optom' | 'maxsus';
  discountAmount?: number;// Qilingan chegirma summasi
  paidAmount?: number; // Ushbu tovar uchun sotuv paytida to'langan qism
  /** Faqat paymentMethod === 'aralash' da: qator tushumining naqd va Click qismlari. */
  paymentParts?: { naqd: number; click_payme: number };
  debtRemaining?: number; // Ushbu tovardan qolgan qarz
  previousCustomerDebt?: number; // Savdo oldidan mijozning jami qarzi
  customerTotalDebt?: number; // Savdo paytidagi jami qarzdorlik
  debtDueDate?: string;
  totalCost: number;      // Jami tan narx (unitCost * quantity)
  totalRevenue: number;   // Jami tushum (unitPrice * quantity - discount)
  profit: number;         // Sof foyda = totalRevenue - totalCost
  timestamp: string;      // ISO sana-vaqt
  paymentMethod?: PaymentMethod;
  counterparty: string;   // Kimdan keldi (Ta'minotchi) yoki Kimga sotildi (Mijoz)
  customerPhone?: string; // Mijoz telefon raqami
  customerAddress?: string; // Qayerga sotildi (Manzil / Joylashuv)
  receiptNumber?: string; // Chek / Kvitansiya raqami
  batchSaleId?: string;   // Bitta savatdagi barcha tovarlar uchun umumiy ID
  returnRequestId?: string;
  originalMovementId?: string; // Qaytarilgan dastlabki sotuv (chiqim) ID si
  returnReason?: string;  // Tovar qaytarilish sababi
  isReturn?: boolean;     // Qaytarilgan tovar belgisi
  notes?: string;
  employeeId?: string;   // Savdoni amalga oshirgan xodim
  employeeName?: string;
  isHistoricalAggregate?: boolean; // Eski tizimdan oylik jami; oddiy savdo tushumiga qo'shilmaydi
  turnoverImportId?: string;
  turnoverPeriod?: { from: string; to: string };
  approvedByName?: string; // 7 kundan eski qaytarishni tasdiqlagan Rahbar
}

export interface StoreSettings {
  name: string;
  tagline?: string;
  address: string;
  phone: string;
  phone2?: string;
  accountantName: string;
  workingHours?: string;
  adminPin?: string;
}

export interface SaleReceiptData {
  currency?: Currency;
  receiptNumber: string;
  date: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string; // Qayerga sotildi
  paymentMethod: PaymentMethod;
  items: {
    id?: string;
    name: string;
    category?: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  subtotal: number;
  discount?: number;
  total: number;
  paidAmount?: number;
  /** Aralash to'lovda: naqd va Click qismlari. */
  paymentParts?: { naqd: number; click_payme: number };
  changeAmount?: number;
  notes?: string;
  cashierName?: string;
  isDebt?: boolean;
  debtRemaining?: number;
  previousCustomerDebt?: number;
  customerTotalDebt?: number;
  debtDueDate?: string;
  isReturn?: boolean;
  returnReason?: string;
  showPrices?: boolean; // Narxlar ko'rinishi (o'chirilsa faqat tovar nomi, toifasi va soni qoladi)
}

export interface DebtRecord {
  currency?: Currency;
  id: string;
  movementId?: string;
  customerName: string;
  customerPhone: string;
  totalDebt: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string;
  createdAt: string;
  status: 'faol' | 'qisman_tolandi' | 'yopildi';
  notes?: string;
  paymentHistory?: {
    date: string;
    amount: number;
    /** 'avans' — mijozning oldindan bergan ortiqcha puli (haqqi) shu nasiyaga hisoblandi; kassaga yangi pul emas. */
    method: 'naqd' | 'click_payme' | 'vazvrat' | 'avans';
    employeeId?: string;
    employeeName?: string;
  }[];
  /**
   * 'avans' — nasiya emas: mijoz qarzidan ortiq bergan pul (haqqi). totalDebt = paidAmount = summa,
   * holati doim 'yopildi'. Haqqi keyingi nasiyasiga 'avans' to'lovi sifatida avtomatik hisoblanadi.
   */
  kind?: 'avans';
  /** Rahbar tomonidan qilingan tahrir/bekor qilish izlari (o'chirilmaydi). */
  auditLog?: { date: string; by?: string; action: 'tahrir' | 'bekor' | 'tiklash'; details: string }[];
  /** Qo'lda yozilgan nasiyani kim kiritgani. */
  createdByName?: string;
  cancelledAt?: string;
}

export interface SupplierPaymentEntry {
  id: string;
  date: string;
  amount: number;
  method: 'naqd' | 'karta' | 'hisob_raqam';
  notes?: string;
}

export interface SupplierDebtRecord {
  currency?: Currency;
  id: string;
  supplierName: string;          // Ta'minotchi yoki diler nomi (masalan: Abu Saxiy Remax, Malika optom)
  supplierPhone?: string;        // Telefon raqami
  productSummary: string;        // Olingan tovarlar yoki partiya tavsifi
  totalDebt: number;             // Jami tovarlar qiymati (tan narx bo'yicha)
  paidAmount: number;            // To'langan qismi
  remainingAmount: number;       // Ta'minotchiga qolgan qarzimiz
  dueDate?: string;              // To'lash / qaytarish sanasi
  createdAt: string;             // Olingan sana
  status: 'faol' | 'qisman_tolandi' | 'yopildi';
  notes?: string;
  paymentHistory?: SupplierPaymentEntry[];
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes?: string;
  createdAt?: string;
  lastVisit?: string;
}

export interface DailySummary {
  date: string;
  totalKirimCost: number;
  totalKirimQuantity: number;
  totalChiqimRevenue: number;
  totalChirimCost: number;
  totalProfit: number;
  totalChiqimQuantity: number;
  cashRevenue: number;
  clickRevenue: number;
  debtRevenue: number;
}

export interface OrderItem {
  id: string;
  name: string;
  category: string;
  model: string;
  quantity: number;
  unit: string;
  purchasePrice: number;
  currentStock: number;
  selected: boolean;
  notes?: string;
  barcode?: string;
  supplier?: string;
  isCustom?: boolean;
}

export interface ParsedInvoiceItem {
  id: string;
  name: string;
  quantity: number;
  costPrice: number;
  sellingPrice: number;
  wholesalePrice?: number;
  category: string;
  brand?: string;
  rawLine?: string;
  matchedProductId?: string;
  selected: boolean;
}

export interface ParsedInvoiceResult {
  supplier?: string;
  date?: string;
  totalSum?: number;
  notes?: string;
  items: ParsedInvoiceItem[];
}

export type OnlineOrderStatus = 'yangi' | 'qabul_qilindi' | 'chiqarildi' | 'yetkazilmoqda' | 'bajarildi' | 'bekor_qilindi';

export interface OnlineOrderItem {
  productId: string;
  productName: string;
  category: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  barcode?: string;
  brand?: string;
}

export interface OnlineOrder {
  id: string;
  orderNumber: string;
  receiptNumber: string;
  source: 'telegram_miniapp' | 'telegram_bot' | 'web';
  status: OnlineOrderStatus;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  telegramUserId?: string | number;
  telegramUsername?: string;
  paymentMethod: PaymentMethod;
  deliveryType: 'olib_ketish' | 'yetkazib_berish';
  items: OnlineOrderItem[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  notes?: string;
  isPrinted: boolean;
  printedAt?: string;
  /** Kassada sotilgan vaqt (shundan keyin ombordan chiqqan). Bo'sh — hali zakaz. */
  soldAt?: string;
}

export interface TelegramMiniAppOrderPayload {
  items: Array<{
    productId?: string;
    productName?: string;
    category?: string;
    barcode?: string;
    quantity: number;
    unitPrice?: number;
  }>;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  deliveryType?: 'olib_ketish' | 'yetkazib_berish';
  paymentMethod?: PaymentMethod;
  telegramUserId?: string | number;
  telegramUsername?: string;
  notes?: string;
}

/** Inventarizatsiya (sanoq) natijasi. Omborga sanoq boshlangandagi qoldiqdan farq yoziladi. */
export interface InventoryCountLine {
  productId: string;
  name: string;
  category: string;
  /** Sanoq boshlanganda CRMdagi qoldiq. */
  expected: number;
  counted: number;
  /** Yozishdan oldingi va keyingi joriy qoldiq (sanoq paytida sotuv bo'lgan bo'lsa expected dan farq qiladi). */
  before: number;
  after: number;
  unitCost: number;
}

export interface InventoryCount {
  id: string;
  startedAt: string;
  createdAt: string;
  byName?: string;
  note?: string;
  category?: string;
  lines: InventoryCountLine[];
  totals: { lines: number; shortQty: number; shortCost: number; overQty: number; overCost: number };
}
