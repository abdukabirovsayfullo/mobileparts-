import { ProductSearchList } from './ProductSearchList';
import { debtCustomerError } from '../utils/checkoutCustomer';
import { DailySalesPanel } from './DailySalesPanel';
import { sameCustomer as matchesCustomer } from '../utils/customerIdentity';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Product, StockMovement, PaymentMethod, DebtRecord, SaleReceiptData, CustomerProfile, Currency } from '../types';
import { currencyOf, roundMoney, sumByCurrency } from '../utils/money';
import { formatMoney, formatDate } from '../utils/formatters';
import { PrintReceiptModal } from './PrintReceiptModal';
import { customerNetBalance, sameCustomerDebts } from '../utils/saleAccounting';
import { exactProductCodeMatch, searchProducts } from '../utils/productSearch';
import { buildCustomerOptions, CustomerOption, normalizeSearchText, RemoteDebtHit, searchCustomerOptions } from '../utils/customerSearch';
import { 
  ArrowUpRight, 
  Search, 
  ShoppingCart, 
  Trash2, 
  CheckCircle2, 
  Wallet, 
  CreditCard, 
  BookOpen, 
  TrendingUp, 
  AlertTriangle,
  Receipt,
  Plus,
  Printer,
  MapPin,
  User,
  Phone,
  Clock,
  History,
  Sparkles,
  ChevronDown,
  X,
  Percent,
  Tag,
  Briefcase,
  Edit3,
  Package,
  Eye,
  EyeOff,
  FileText,
  SlidersHorizontal
} from 'lucide-react';

interface ChiqimFormViewProps {
  products: Product[];
  recentChiqimMovements: StockMovement[];
  historyMovements?: StockMovement[];
  topSlot?: React.ReactNode;
  presetCustomer?: { name: string; phone: string; address: string; nonce: number } | null;
  /** Online (mini-app) zakaz: tovarlari savatga yuklanadi; sotilgach onOrderSold chaqiriladi. */
  presetOrder?: PresetOrder | null;
  onOrderSold?: (orderId: string, receiptNumber: string) => void;
  customers?: CustomerProfile[];
  debts?: DebtRecord[];
  onConfirmChiqim: (
    items: {
      product: Product;
      quantity: number;
      unitPrice: number;
    }[],
    paymentMethod: PaymentMethod,
    customerName: string,
    customerPhone: string,
    customerAddress: string,
    notes: string,
    debtDetails?: {
      paidNow: number;
      discountAmount?: number;
      receiptNumber?: string;
      cashPart?: number;
    }
  ) => Promise<void>;
  onPrintReceipt?: (movement: StockMovement) => void;
  onQuickPayPastDebt?: (debtId: string, amount: number, method: 'naqd' | 'click_payme') => void;
}

const wholesaleOf = (p: Product): number => p.wholesalePrice || roundMoney(p.sellingPrice * 0.8, currencyOf(p));

export interface PresetOrder {
  id: string;
  orderNumber: string;
  items: { productId: string; productName: string; quantity: number; unitPrice: number }[];
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  nonce: number;
}

interface ChiqimCartItem {
  product: Product;
  quantity: number;
  unitPrice: number;
  priceType?: 'chakana' | 'optom' | 'maxsus';
}

// Savatdagi miqdorni qo'lda yozib kiritish maydoni.
// Yozish paytida qiymat erkin o'zgaradi, Enter yoki maydondan chiqqanda tasdiqlanadi.
const CartQuantityInput: React.FC<{
  quantity: number;
  max: number;
  onCommit: (qty: number) => void;
}> = ({ quantity, max, onCommit }) => {
  const [draft, setDraft] = useState(String(quantity));

  useEffect(() => {
    setDraft(String(quantity));
  }, [quantity]);

  const commit = () => {
    const parsed = parseInt(draft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setDraft(String(quantity));
      return;
    }
    if (parsed > max) {
      alert(`Omborda faqat ${max} dona bor!`);
      setDraft(String(quantity));
      return;
    }
    if (parsed !== quantity) onCommit(parsed);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setDraft(String(quantity));
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="w-12 px-1 py-1.5 bg-white border-x border-stone-200 text-center text-base font-black text-stone-900 focus:outline-none focus:ring-1 focus:ring-amber-400"
      title="Miqdorni yozib kiriting"
      aria-label="Miqdor"
    />
  );
};

export const ChiqimFormView: React.FC<ChiqimFormViewProps> = ({
  products,
  recentChiqimMovements,
  historyMovements,
  topSlot,
  presetCustomer,
  presetOrder,
  onOrderSold,
  customers = [],
  debts = [],
  onConfirmChiqim,
  onPrintReceipt,
  onQuickPayPastDebt
}) => {
  const [cart, setCart] = useState<ChiqimCartItem[]>([]);
  // Bitta chekda bitta valyuta: savatning valyutasi birinchi tovardan olinadi.
  const cartCurrency: Currency = cart.length > 0 ? currencyOf(cart[0].product) : 'UZS';
  const [currencyFilter, setCurrencyFilter] = useState<'all' | Currency>('all');
  const debtLabel = (list: DebtRecord[]) => {
    const totals = sumByCurrency(list, (d) => d.remainingAmount);
    return [totals.UZS > 0 ? formatMoney(totals.UZS) : '', totals.USD > 0 ? formatMoney(totals.USD, 'USD') : ''].filter(Boolean).join(' + ');
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [visibleProductCount, setVisibleProductCount] = useState(60);

  // Optom vs Chakana mode
  const [priceMode, setPriceMode] = useState<'chakana' | 'optom'>('chakana');

  // Skitka (Chegirma)
  const [discountType, setDiscountType] = useState<'som' | 'foiz'>('som');
  const [discountValue, setDiscountValue] = useState<number>(0);

  // Checkout inputs
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('nasiya');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('+998 ');
  const [customerAddress, setCustomerAddress] = useState('Do\'kondan olib ketildi (Paxtaobod)');
  const [cashReceived, setCashReceived] = useState<number>(0);
  // Aralash to'lov: naqd va Click qismlari (yig'indisi chek summasiga teng bo'lishi shart).
  const [splitCash, setSplitCash] = useState<number>(0);
  const [splitClick, setSplitClick] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(false);
  // Toggle 'Price View' mode for sales receipt: true = full prices, false = only product names, quantities, and categories
  const [receiptPriceView, setReceiptPriceView] = useState<boolean>(true);
  const [printOnOpen, setPrintOnOpen] = useState(false);
  const [receiptToPrint, setReceiptToPrint] = useState<SaleReceiptData | null>(null);
  const [showAdditional, setShowAdditional] = useState(false);

  // Phone sale flow: select products, review the cart, then take payment.
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart' | 'payment'>('catalog');
  const saleAttempt = useRef<{ payload: string; receipt: string } | null>(null);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const [saleError, setSaleError] = useState('');

  React.useEffect(() => {
    setVisibleProductCount(60);
  }, [searchQuery, selectedCategory]);

  // CRM autocomplete & dropdown state
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  /** Telefon qaysi tanlangan mijozdan avtomatik to'ldirilgani (ism o'zgarsa tozalanadi). */
  const [autoPhoneName, setAutoPhoneName] = useState('');
  const [customerEditorOpen, setCustomerEditorOpen] = useState(true);
  const previousCartSize = useRef(0);
  // Savatdagi tovarlar qaysi online zakazdan yuklangan (sotilgach zakaz "bajarildi" bo'ladi).
  const [linkedOrder, setLinkedOrder] = useState<{ id: string; orderNumber: string } | null>(null);
  const [orderLoadError, setOrderLoadError] = useState('');
  React.useEffect(() => {
    if (!presetOrder) return;
    const missing: string[] = [];
    const items: ChiqimCartItem[] = [];
    for (const it of presetOrder.items) {
      const product = products.find((p) => p.id === it.productId);
      if (!product) { missing.push(it.productName); continue; }
      if (product.stock < it.quantity) missing.push(`${it.productName} (omborda ${Math.max(0, product.stock)} ta)`);
      items.push({ product, quantity: it.quantity, unitPrice: it.unitPrice, priceType: 'maxsus' });
    }
    setCart(items);
    setCustomerName(presetOrder.customerName);
    setCustomerPhone(presetOrder.customerPhone || '+998 ');
    setAutoPhoneName(normalizeSearchText(presetOrder.customerName));
    setCustomerAddress(presetOrder.customerAddress || "Do'kondan olib ketildi (Paxtaobod)");
    setCustomerEditorOpen(!!debtCustomerError(presetOrder.customerName, presetOrder.customerPhone || ''));
    setNotes(`Online zakaz #${presetOrder.orderNumber}`);
    setLinkedOrder({ id: presetOrder.id, orderNumber: presetOrder.orderNumber });
    setOrderLoadError(missing.length ? `Diqqat: ${missing.join(', ')} — tekshiring.` : '');
    setMobileTab('cart');
  }, [presetOrder?.nonce]);
  React.useEffect(() => {
    if (previousCartSize.current > 0 && cart.length === 0) {
      setLinkedOrder(null); setOrderLoadError('');
      setCustomerName(''); setCustomerPhone('+998 ');
      setCustomerAddress("Do'kondan olib ketildi (Paxtaobod)");
      setPaymentMethod('nasiya'); setCashReceived(0);
      setCustomerEditorOpen(true); setShowCustomerDropdown(false);
      setSaleError(''); setNotes(''); setDiscountValue(0);
      saleAttempt.current = null;
    }
    previousCartSize.current = cart.length;
  }, [cart.length]);


  // Quick Pay Modal for Past Debt
  const [selectedDebtToPay, setSelectedDebtToPay] = useState<DebtRecord | null>(null);
  const [quickPayAmount, setQuickPayAmount] = useState<number>(0);
  const [quickPayMethod, setQuickPayMethod] = useState<'naqd' | 'click_payme'>('naqd');

  // Calculate customer debt and past records automatically!
  const customerDebtInfo = useMemo(() => {
    if (!customerName || customerName.trim() === "Do'kon mijozi") {
      return { totalDebt: 0, activeDebts: [], customerRecord: null };
    }
    const cleanName = customerName.trim().toLowerCase();
    const phoneDigits = customerPhone.replace(/\D/g, '').slice(-9);
    
    // Eski qarzlar: telefonsiz yozilgan nasiyalar ham shu mijozga bog'lanadi.
    const activeDebts = sameCustomerDebts(debts, customerName, customerPhone).filter((d) => d.status !== 'yopildi' && !d.cancelledAt);
    // Qarzi minus haqqi: manfiy bo'lsa mijozning ortiqcha bergan puli bor.
    const totalDebt = customerNetBalance(debts, customerName, customerPhone, cartCurrency);

    // Find known customer profile
    const customerRecord = customers.find(
      (c) => matchesCustomer(customerName, customerPhone, c.name, c.phone)
    );

    return { totalDebt, activeDebts, customerRecord };
  }, [customerName, customerPhone, debts, customers, cartCurrency]);

  // Serverdagi doimiy mijozlar reestri va nasiyalardan ham qidiriladi:
  // kassirda mahalliy ro'yxat bo'sh bo'ladi, rahbarda esa eskirgan bo'lishi mumkin.
  const [remoteCustomers, setRemoteCustomers] = useState<CustomerProfile[]>([]);
  const [remoteDebts, setRemoteDebts] = useState<RemoteDebtHit[]>([]);
  const [remoteSearching, setRemoteSearching] = useState(false);
  useEffect(() => {
    const q = customerName.trim();
    if (q.length < 2 || normalizeSearchText(q) === 'dokon mijozi') {
      setRemoteCustomers([]);
      setRemoteDebts([]);
      setRemoteSearching(false);
      return;
    }
    setRemoteSearching(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const get = async (url: string) => {
        try {
          const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
          const body = await response.json();
          return response.ok && Array.isArray(body.data) ? body.data : [];
        } catch {
          return [];
        }
      };
      const [found, foundDebts] = await Promise.all([
        get(`/api/v1/customers?q=${encodeURIComponent(q)}`),
        get(`/api/v1/debts/lookup?q=${encodeURIComponent(q)}`)
      ]);
      if (controller.signal.aborted) return;
      setRemoteCustomers(found);
      setRemoteDebts(foundDebts);
      setRemoteSearching(false);
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [customerName]);

  const customerOptions = useMemo(
    () => buildCustomerOptions(customers, debts, remoteCustomers, remoteDebts),
    [customers, debts, remoteCustomers, remoteDebts]
  );
  const quickCustomers = useMemo(() => searchCustomerOptions(customerOptions, '', 8), [customerOptions]);
  const matchingCustomers = useMemo(() => searchCustomerOptions(customerOptions, customerName), [customerOptions, customerName]);
  const optionDebtLabel = (o: CustomerOption) =>
    [o.debtUZS > 0 ? formatMoney(o.debtUZS) : '', o.debtUSD > 0 ? formatMoney(o.debtUSD, 'USD') : ''].filter(Boolean).join(' + ');

  // «Doimiy mijozlar» bo'limidan tanlangan mijoz sotuv formasiga to'ldiriladi
  React.useEffect(() => {
    if (!presetCustomer) return;
    setCustomerName(presetCustomer.name);
    setCustomerPhone(presetCustomer.phone || '+998 ');
    setAutoPhoneName(normalizeSearchText(presetCustomer.name));
    setCustomerAddress(presetCustomer.address || 'Paxtaobod');
    setCustomerEditorOpen(!!debtCustomerError(presetCustomer.name,presetCustomer.phone || ''));
  }, [presetCustomer?.nonce]);

  // Helper to select a customer
  const handleSelectCustomer = (c: { name: string; phone?: string; address?: string }) => {
    setCustomerName(c.name);
    setCustomerPhone(c.phone || '+998 ');
    setAutoPhoneName(normalizeSearchText(c.name));
    setCustomerAddress(c.address || 'Paxtaobod');
    setCustomerEditorOpen(!!debtCustomerError(c.name,c.phone || ''));
    setShowCustomerDropdown(false);
  };

  // Filter products for quick selection
  const hasUsdProducts = products.some((p) => currencyOf(p) === 'USD');
  // Savatda tovar bo'lsa faqat shu valyutadagi tovarlar ko'rsatiladi (aralashtirib bo'lmaydi).
  const activeCurrencyFilter: 'all' | Currency = cart.length > 0 ? cartCurrency : currencyFilter;
  const filteredProducts = useMemo(() => searchProducts(
    products.filter((p) => (selectedCategory === 'all' || p.category === selectedCategory) && (activeCurrencyFilter === 'all' || currencyOf(p) === activeCurrencyFilter)),
    searchQuery
  ), [products, selectedCategory, searchQuery, activeCurrencyFilter]);
  const displayedProducts = filteredProducts.slice(0, visibleProductCount);

  const categories = ['all', ...Array.from(new Set(products.map((p) => p.category)))];

  // Add to sales cart with active price mode (Optom or Chakana)
  const handleAddToCart = (product: Product, overridePrice?: number) => {
    if (product.stock <= 0) {
      alert('Ushbu mahsulot omborda qolmagan!');
      return;
    }
    if (cart.length > 0 && currencyOf(product) !== cartCurrency) {
      alert("Bitta chekda faqat bitta valyuta bo'lishi mumkin. So'mli va dollarli tovarlarni alohida savdo qiling.");
      return;
    }

    const defaultPrice = overridePrice !== undefined 
      ? overridePrice 
      : (priceMode === 'optom' ? (wholesaleOf(product)) : product.sellingPrice);

    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        if (existing.quantity >= product.stock) {
          alert(`Omborda faqat ${product.stock} dona mavjud!`);
          return prev;
        }
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [
        ...prev,
        {
          product,
          quantity: 1,
          unitPrice: defaultPrice,
          priceType: priceMode
        }
      ];
    });
  };

  // Mass switch cart prices between Optom and Chakana
  const handleSetCartMode = (mode: 'chakana' | 'optom') => {
    setPriceMode(mode);
    setCart((prev) =>
      prev.map((item) => ({
        ...item,
        unitPrice:
          mode === 'optom'
            ? wholesaleOf(item.product)
            : item.product.sellingPrice,
        priceType: mode
      }))
    );
  };

  const handleUpdateQuantity = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id === productId) {
            const newQty = item.quantity + delta;
            if (newQty > item.product.stock) {
              alert(`Omborda faqat ${item.product.stock} dona bor!`);
              return item;
            }
            return { ...item, quantity: newQty };
          }
          return item;
        })
        .filter((item) => item.quantity > 0)
    );
  };

  // Miqdorni to'g'ridan-to'g'ri o'rnatish (qo'lda yozilganda)
  const handleSetQuantity = (productId: string, qty: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.product.id !== productId) return item;
        const safeQty = Math.max(1, Math.min(Math.floor(qty), item.product.stock));
        return { ...item, quantity: safeQty };
      })
    );
  };

  // Immediate in-place price edit for a product in cart
  const handleUpdatePrice = (productId: string, newPrice: number) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId 
          ? { ...item, unitPrice: Math.max(0, newPrice), priceType: 'maxsus' } 
          : item
      )
    );
  };

  const handleRemoveFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  // Subtotal, Discount & Grand Total Calculations
  const subtotalRevenue = roundMoney(cart.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice,
    0
  ), cartCurrency);
  const subtotalCost = roundMoney(cart.reduce(
    (sum, item) => sum + item.quantity * item.product.purchasePrice,
    0
  ), cartCurrency);

  const discountAmount = useMemo(() => {
    if (!discountValue || discountValue <= 0) return 0;
    if (discountType === 'som') {
      return Math.min(subtotalRevenue, Math.max(0, discountValue));
    } else {
      const pct = Math.min(100, Math.max(0, discountValue));
      return Math.min(subtotalRevenue, roundMoney((subtotalRevenue * pct) / 100, cartCurrency));
    }
  }, [subtotalRevenue, discountValue, discountType, cartCurrency]);

  const grandTotalRevenue = roundMoney(Math.max(0, subtotalRevenue - discountAmount), cartCurrency);
  const estimatedProfit = roundMoney(grandTotalRevenue - subtotalCost, cartCurrency);

  // Auto-debt calculation when customer pays less than bill
  const isUnderpaid = cashReceived > 0 && cashReceived < grandTotalRevenue;
  const unpaidRemaining = isUnderpaid
    ? roundMoney(grandTotalRevenue - cashReceived, cartCurrency)
    : paymentMethod === 'nasiya'
    ? roundMoney(Math.max(0, grandTotalRevenue - (cashReceived || 0)), cartCurrency)
    : 0;

  const checkoutCustomerError = unpaidRemaining > 0 ? debtCustomerError(customerName, customerPhone) : '';

  const isSplitPayment = paymentMethod === 'aralash';
  const splitError = !isSplitPayment ? ''
    : cartCurrency !== 'UZS' ? "Aralash to'lov faqat so'mli savdoda bo'ladi."
    : splitCash <= 0 || splitClick <= 0 ? "Naqd va Click summalarini kiriting."
    : roundMoney(splitCash + splitClick, cartCurrency) !== grandTotalRevenue
      ? `Naqd + Click (${formatMoney(roundMoney(splitCash + splitClick, cartCurrency), cartCurrency)}) chek summasiga (${formatMoney(grandTotalRevenue, cartCurrency)}) teng bo'lishi kerak.`
      : '';

  const changeAmount = cashReceived > grandTotalRevenue ? roundMoney(cashReceived - grandTotalRevenue, cartCurrency) : 0;

  const handleFinalizeSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      alert('Avval sotilayotgan tovarlarni tanlang!');
      return;
    }

    const currentCustomer = customerName.trim() || 'Do\'kon mijozi';
    const currentPhone = customerPhone.trim();
    const currentAddress = customerAddress.trim() || 'Do\'kondan olib ketildi (Paxtaobod)';
    const currentNotes = notes.trim();

    if (isSplitPayment && splitError) {
      setSaleError(splitError);
      return;
    }

    // Determine how much is paid and if debt should be generated
    const effectivePaid = isSplitPayment ? grandTotalRevenue : paymentMethod === 'nasiya'
      ? Math.min(Math.max(0, cashReceived || 0), grandTotalRevenue)
      : (cashReceived > 0 ? Math.min(cashReceived, grandTotalRevenue) : grandTotalRevenue);
    const effectiveRemainingDebt = roundMoney(Math.max(0, grandTotalRevenue - effectivePaid), cartCurrency);

    const willBeDebt = effectiveRemainingDebt > 0;
    if (willBeDebt && debtCustomerError(currentCustomer, currentPhone)) {
      setSaleError(debtCustomerError(currentCustomer, currentPhone));
      return;
    }
    const salePaymentMethod = willBeDebt ? 'nasiya' : paymentMethod === 'nasiya' ? 'naqd' : paymentMethod;

    const saleNotesWithDiscount = discountAmount > 0
      ? `${currentNotes ? currentNotes + ' | ' : ''}Chegirma (Skitka): ${formatMoney(discountAmount, cartCurrency)}`
      : currentNotes;

    const payload = JSON.stringify({
      items: cart.map(({ product, quantity, unitPrice }) => [product.id, quantity, unitPrice]),
      salePaymentMethod, currentCustomer, currentPhone, currentAddress,
      saleNotesWithDiscount, effectivePaid, discountAmount, splitCash: isSplitPayment ? splitCash : 0
    });
    if (saleAttempt.current?.payload !== payload) {
      saleAttempt.current = {
        payload,
        receipt: `PB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      };
    }
    const receiptNum = saleAttempt.current.receipt;

    setIsSubmittingSale(true);
    setSaleError('');
    try {
      await onConfirmChiqim(
        cart,
        salePaymentMethod,
        currentCustomer,
        currentPhone,
        currentAddress,
        saleNotesWithDiscount,
        { paidNow: effectivePaid, discountAmount, receiptNumber: receiptNum, ...(isSplitPayment ? { cashPart: splitCash } : {}) }
      );
    } catch (error) {
      setSaleError(error instanceof Error ? error.message : 'Savdo saqlanmadi. Internetni tekshirib qayta urinib ko‘ring.');
      return;
    } finally {
      setIsSubmittingSale(false);
    }

    // If autoPrintReceipt is active, open the receipt modal immediately
    if (autoPrintReceipt) {
      const generatedReceipt: SaleReceiptData = {
        receiptNumber: receiptNum,
        currency: cartCurrency,
        date: new Date().toISOString(),
        customerName: currentCustomer,
        customerPhone: currentPhone,
        customerAddress: currentAddress,
        paymentMethod: salePaymentMethod,
        ...(isSplitPayment ? { paymentParts: { naqd: splitCash, click_payme: splitClick } } : {}),
        items: cart.map((c) => ({
          id: c.product.id,
          name: c.product.name,
          category: c.product.category,
          quantity: c.quantity,
          unitPrice: c.unitPrice,
          total: c.quantity * c.unitPrice
        })),
        subtotal: subtotalRevenue,
        total: grandTotalRevenue,
        paidAmount: effectivePaid,
        changeAmount: changeAmount,
        notes: saleNotesWithDiscount,
        cashierName: 'Sayfullo (Hisobchi)',
        isDebt: willBeDebt,
        debtRemaining: effectiveRemainingDebt,
        previousCustomerDebt: customerDebtInfo.totalDebt,
        customerTotalDebt: customerDebtInfo.totalDebt + effectiveRemainingDebt,

        showPrices: receiptPriceView
      };
      setPrintOnOpen(true);
      setReceiptToPrint(generatedReceipt);
    }

    if (linkedOrder) onOrderSold?.(linkedOrder.id, receiptNum);
    setLinkedOrder(null);
    setOrderLoadError('');
    saleAttempt.current = null;
    setCart([]);
    setMobileTab('catalog');
    setCashReceived(0);
    setSplitCash(0);
    setSplitClick(0);
    setDiscountValue(0);
    setNotes('');
    setCustomerName('');
    setCustomerPhone('+998 ');
    setCustomerAddress("Do'kondan olib ketildi (Paxtaobod)");
    setPaymentMethod('nasiya');
    setCustomerEditorOpen(true);
    setShowCustomerDropdown(false);
    setShowAdditional(false);
  };

  const handlePreviewCartReceipt = (showPricesOnly: boolean) => {
    if (cart.length === 0) return;
    const currentCustomer = customerName.trim() || "Do'kon mijozi";
    const currentPhone = customerPhone.trim();
    const currentAddress = customerAddress.trim() || "Do'kondan olib ketildi (Paxtaobod)";
    const receiptNum = `PB-ORD-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

    const tempReceipt: SaleReceiptData = {
      receiptNumber: receiptNum,
      currency: cartCurrency,
      date: new Date().toISOString(),
      customerName: currentCustomer,
      customerPhone: currentPhone,
      customerAddress: currentAddress,
      paymentMethod: paymentMethod,
      items: cart.map((c) => ({
        id: c.product.id,
        name: c.product.name,
        category: c.product.category,
        quantity: c.quantity,
        unitPrice: c.unitPrice,
        total: c.quantity * c.unitPrice
      })),
      subtotal: subtotalRevenue,
      discount: discountAmount,
      total: grandTotalRevenue,
      paidAmount: paymentMethod === 'nasiya' ? Math.min(Math.max(0, cashReceived), grandTotalRevenue) : cashReceived > 0 ? Math.min(cashReceived, grandTotalRevenue) : grandTotalRevenue,
      isDebt: unpaidRemaining > 0,
      debtRemaining: unpaidRemaining,
      previousCustomerDebt: customerDebtInfo.totalDebt,
      customerTotalDebt: customerDebtInfo.totalDebt + unpaidRemaining,

      notes: notes,
      cashierName: 'Sayfullo (Hisobchi)',
      showPrices: showPricesOnly
    };

    setReceiptPriceView(showPricesOnly);
    setPrintOnOpen(false);
    setReceiptToPrint(tempReceipt);
  };

  return (
    <div className="space-y-3 sm:space-y-4 pb-20">
      {/* Mobile Compact Kassa Strip */}
      <div className="lg:hidden bg-amber-400 text-stone-950 rounded-2xl p-3 shadow-xs flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-stone-800">
            Kassa &amp; Savdo
          </div>
          <div className="text-xs font-black text-stone-950">
            Savat: {cart.reduce((s, i) => s + i.quantity, 0)} dona
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] text-stone-800 font-bold uppercase">Savdo summasi:</div>
          <div className="text-sm font-black text-stone-950">{formatMoney(grandTotalRevenue, cartCurrency)}</div>
        </div>
      </div>

      {/* Mobile three-step sale flow */}
      <div className="lg:hidden flex items-center bg-stone-900 p-1 rounded-2xl border border-stone-800 shadow-xs">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={`flex-1 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileTab === 'catalog'
              ? 'bg-amber-400 text-stone-950 shadow-xs'
              : 'text-stone-300 hover:text-white'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>1. Tovarlar</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`flex-1 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer relative ${
            mobileTab === 'cart'
              ? 'bg-amber-400 text-stone-950 shadow-xs'
              : 'text-stone-300 hover:text-white'
          }`}
        >
          <ShoppingCart className="w-4 h-4" />
          <span>2. Savat ({cart.reduce((s, i) => s + i.quantity, 0)})</span>
          {cart.length > 0 && (
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          )}
        </button>
        <button
          type="button"
          disabled={cart.length === 0}
          onClick={() => setMobileTab('payment')}
          className={`flex-1 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
            mobileTab === 'payment'
              ? 'bg-amber-400 text-stone-950 shadow-xs'
              : cart.length > 0
              ? 'text-stone-300 active:text-white'
              : 'text-stone-600 cursor-not-allowed'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>3. To'lov</span>
        </button>
      </div>

      {/* Main Grid: Catalog to select (7 cols) + Sales Cart & Checkout (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
        {/* Left Side: Product Picker */}
        <div className={`${mobileTab === 'catalog' ? 'block' : 'hidden'} lg:block lg:col-span-7 xl:col-span-8 space-y-3`}>
          {/* Price Mode Selector: Chakana vs Optom */}
          <div className="bg-stone-900 text-white rounded-2xl px-3 py-2 shadow-xs flex flex-wrap items-center justify-between gap-2.5 border border-stone-800">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-stone-300">Sotish rejimi:</span>
              <div className="inline-flex rounded-xl p-0.5 bg-stone-800 border border-stone-700">
                <button
                  type="button"
                  onClick={() => handleSetCartMode('chakana')}
                  className={`px-3 py-1 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                    priceMode === 'chakana'
                      ? 'bg-amber-400 text-stone-950 shadow-xs'
                      : 'text-stone-300 hover:text-white'
                  }`}
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>Chakana (Standart)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCartMode('optom')}
                  className={`px-3 py-1 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                    priceMode === 'optom'
                      ? 'bg-blue-500 text-white shadow-xs'
                      : 'text-stone-300 hover:text-white'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>Optom (Ulgurji)</span>
                </button>
              </div>
            </div>

            {cart.length > 0 && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-stone-400">Savatni:</span>
                <button
                  type="button"
                  onClick={() => handleSetCartMode('optom')}
                  className="px-2 py-1 bg-stone-800 hover:bg-blue-600 text-stone-200 hover:text-white rounded-md font-bold transition-colors cursor-pointer border border-stone-700"
                >
                  Optomga o'tkazish
                </button>
                <button
                  type="button"
                  onClick={() => handleSetCartMode('chakana')}
                  className="px-2 py-1 bg-stone-800 hover:bg-amber-400 hover:text-stone-950 text-stone-200 rounded-md font-bold transition-colors cursor-pointer border border-stone-700"
                >
                  Chakanaga o'tkazish
                </button>
              </div>
            )}
          </div>

          {/* Search & Category Filter */}
          <div className="bg-white rounded-2xl border border-stone-200 p-3 shadow-xs space-y-2.5">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
              <input
                type="text"
                autoFocus={typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches}
                placeholder="Tovar nomi, brendi yoki shtrix-kodini yozing..."
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); if (e.target.value.trim()) setSelectedCategory('all'); }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const exact = exactProductCodeMatch(products, searchQuery);
                  if (exact) { e.preventDefault(); handleAddToCart(exact); setSearchQuery(''); }
                }}
                className="w-full pl-12 pr-4 py-3.5 bg-stone-50 border-2 border-stone-200 rounded-xl text-base font-semibold focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200"
              />
            </div>

            {searchQuery.trim() && <ProductSearchList products={displayedProducts} total={filteredProducts.length} mode={priceMode} onPick={handleAddToCart} onMore={() => setVisibleProductCount(n => n + 60)} />}

            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none text-sm pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-xl whitespace-nowrap font-bold transition-colors cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-amber-400 text-stone-950 shadow-xs'
                      : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                  }`}
                >
                  {cat === 'all' ? 'Barcha tovarlar' : cat}
                </button>
              ))}
            </div>
          </div>

          {(hasUsdProducts || cart.length > 0) && (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-stone-500">Valyuta:</span>
              {(['all', 'UZS', 'USD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={cart.length > 0}
                  onClick={() => setCurrencyFilter(c)}
                  className={`px-3 py-1 rounded-lg font-bold ${activeCurrencyFilter === c ? 'bg-stone-950 text-white' : 'bg-white border border-stone-200 text-stone-700'} ${cart.length > 0 ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {c === 'all' ? 'Hammasi' : c === 'UZS' ? "So'm" : '$ Dollar'}
                </button>
              ))}
              {cart.length > 0 && <span className="text-stone-500">Savat valyutasi: {cartCurrency === 'USD' ? '$ Dollar' : "So'm"}. Boshqa valyutadagi tovar uchun alohida savdo qiling.</span>}
            </div>
          )}

          {topSlot}

          {/* Product Items Cards with both Retail & Wholesale prices */}
          <div className={`${searchQuery.trim() ? 'hidden' : 'grid'} grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2.5 max-h-[70vh] lg:max-h-[calc(100vh-17rem)] overflow-y-auto pr-1 content-start`}>
            {filteredProducts.length === 0 && <div className="sm:col-span-2 rounded-2xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">Hech narsa topilmadi. Tovar nomi yoki kodini tekshiring.</div>}
            {displayedProducts.map((p) => {
              const isLowStock = p.stock <= p.minStockAlert;
              const isOutOfStock = p.stock <= 0;
              const wholesalePrice = wholesaleOf(p);

              const inCart = cart.find((i) => i.product.id === p.id)?.quantity || 0;
              const mainPrice = priceMode === 'optom' ? wholesalePrice : p.sellingPrice;
              const otherPrice = priceMode === 'optom' ? p.sellingPrice : wholesalePrice;

              return (
                <div
                  key={p.id}
                  onClick={() => !isOutOfStock && handleAddToCart(p)}
                  className={`relative bg-white rounded-xl border-2 p-3 shadow-xs transition-all flex flex-col justify-between gap-2 cursor-pointer select-none active:scale-[0.99] ${
                    isOutOfStock
                      ? 'opacity-50 border-stone-200 cursor-not-allowed'
                      : inCart > 0
                      ? 'border-emerald-500 bg-emerald-50/40'
                      : priceMode === 'optom'
                      ? 'border-blue-100 hover:border-blue-500 hover:shadow-sm'
                      : 'border-stone-200 hover:border-amber-400 hover:shadow-sm'
                  }`}
                >
                  {inCart > 0 && (
                    <span className="absolute -top-2 -right-2 min-w-6 h-6 px-1.5 rounded-full bg-emerald-500 text-white text-xs font-black flex items-center justify-center shadow">
                      {inCart}
                    </span>
                  )}
                  <h4 className="font-black text-[15px] leading-snug text-stone-900 line-clamp-2">
                    {p.name}
                  </h4>
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className={`font-black text-xl leading-none ${priceMode === 'optom' ? 'text-blue-600' : 'text-amber-600'}`}>
                        {formatMoney(mainPrice, currencyOf(p))}
                      </div>
                      <div className="text-xs text-stone-500 font-semibold mt-1">
                        {priceMode === 'optom' ? 'Chakana' : 'Optom'}: {formatMoney(otherPrice, currencyOf(p))}
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className={`text-sm font-black px-2 py-0.5 rounded-lg ${
                          isOutOfStock
                            ? 'bg-red-100 text-red-700'
                            : isLowStock
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        {isOutOfStock ? 'Tugagan' : `${p.stock} ta`}
                      </span>
                      <div className="text-[11px] text-stone-400 mt-1 truncate max-w-[110px]">{p.category}{p.barcode ? ` · ${p.barcode.slice(-6)}` : ''}</div>
                    </div>
                  </div>
                </div>
              );
            })}
            {visibleProductCount < filteredProducts.length && (
              <button
                type="button"
                onClick={() => setVisibleProductCount(count => count + 60)}
                className="sm:col-span-2 2xl:col-span-3 rounded-xl border-2 border-dashed border-stone-300 bg-white py-3 text-sm font-black text-stone-700 active:bg-stone-100"
              >
                Yana tovarlarni ko‘rsatish ({filteredProducts.length - visibleProductCount} ta)
              </button>
            )}
          </div>

        </div>

        {/* Floating Mobile Cart Bar when browsing Catalog on Phone */}
        {cart.length > 0 && mobileTab === 'catalog' && (
          <div className="no-print lg:hidden fixed bottom-16 inset-x-3 z-30 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className="w-full bg-amber-400 hover:bg-amber-300 text-stone-950 p-3 rounded-2xl shadow-2xl flex items-center justify-between font-black border-2 border-stone-950 active:scale-98 transition-transform cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-stone-950 text-amber-400 flex items-center justify-center text-sm shadow-xs">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div className="text-left leading-tight">
                  <div className="text-xs font-black">{cart.reduce((s, i) => s + i.quantity, 0)} ta tovar savatda</div>
                  <div className="text-[11px] text-stone-800 font-bold">{formatMoney(grandTotalRevenue, cartCurrency)}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 bg-stone-950 text-amber-400 px-3.5 py-2 rounded-xl text-xs font-black shadow-xs">
                <span>Savatni ko‘rish</span>
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </button>
          </div>
        )}

        {/* Right Side: Sales Cart & Checkout (5 cols) */}
        <div className={`${mobileTab !== 'catalog' ? 'block' : 'hidden'} lg:flex lg:col-span-5 xl:col-span-4 lg:sticky lg:top-24 lg:self-start  bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 shadow-xs flex flex-col space-y-3`}>
          {/* Mobile Back to Catalog Button */}
          <div className="lg:hidden flex items-center justify-between pb-2 border-b border-stone-100">
            <button
              type="button"
              onClick={() => setMobileTab(mobileTab === 'payment' ? 'cart' : 'catalog')}
              className="text-xs font-bold text-stone-700 bg-stone-100 hover:bg-stone-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
            >
              <span>← {mobileTab === 'payment' ? 'Savatga qaytish' : 'Tovarlarga qaytish'}</span>
            </button>
            <span className="text-xs font-black text-amber-600">
              Jami: {formatMoney(grandTotalRevenue, cartCurrency)}
            </span>
          </div>

          <div className={`${mobileTab === 'cart' ? 'flex' : 'hidden'} lg:flex flex-wrap items-center justify-between border-b border-stone-100 pb-3 gap-2`}>
            <h3 className="font-black text-sm text-stone-900 flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-amber-500" />
              <span>Savat ({cart.length})</span>
            </h3>
            {cart.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePreviewCartReceipt(false)}
                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                  title="Savatdagi tovarlarni narxlarsiz Buyurtma Ro'yxati (Order list) sifatida ko'rish va chop etish"
                >
                  <EyeOff className="w-3 h-3 text-emerald-600" />
                  <span>Buyurtma</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePreviewCartReceipt(true)}
                  className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer transition-colors"
                  title="Savatdagi tovarlarni to'liq kassa cheki ko'rinishida ko'rish"
                >
                  <Receipt className="w-3 h-3 text-amber-600" />
                  <span>Chek</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs text-red-600 hover:text-red-700 font-bold cursor-pointer ml-1 p-0.5 hover:bg-red-50 rounded"
                  title="Savatni tozalash"
                >
                  Tozalash
                </button>
              </div>
            )}
          </div>

          {linkedOrder && (
            <div className={`${mobileTab === 'cart' || mobileTab === 'payment' ? 'block' : 'hidden'} lg:block rounded-xl border border-sky-300 bg-sky-50 px-3 py-2 text-xs text-sky-900`}>
              <b>Online zakaz #{linkedOrder.orderNumber}</b> savatga yuklandi. To'lovni (naqd, Click yoki nasiya) tanlab sotsangiz,
              tovar ombordan chiqadi va zakaz "Bajarildi" bo'ladi.
              {orderLoadError && <div className="mt-1 font-bold text-red-700">{orderLoadError}</div>}
            </div>
          )}

          {/* Cart Items List with INLINE PRICE EDITING & QUICK OPTOM/CHAKANA BUTTONS */}
          <div className={`${mobileTab === 'cart' ? 'block' : 'hidden'} lg:block flex-1 lg:flex-none max-h-[52vh] lg:max-h-[22vh] overflow-y-auto divide-y divide-stone-100`}>
            {cart.length === 0 ? (
              <p className="rounded-xl bg-stone-50 px-3 py-4 text-center text-xs text-stone-600">
                Savat bo'sh. Tovarni tanlab savatga qo'shing.
              </p>
            ) : (
              cart.map((item) => {
                const optomPrice = wholesaleOf(item.product);
                const chakanaPrice = item.product.sellingPrice;

                return (
                  <div key={item.product.id} className="py-3 text-sm space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-black text-stone-900 line-clamp-2">
                        {item.product.name}
                      </span>
                      <button
                        onClick={() => handleRemoveFromCart(item.product.id)}
                        className="text-stone-400 hover:text-red-600 cursor-pointer p-0.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {/* Quantity buttons */}
                      <div className="flex items-center border border-stone-200 rounded-lg bg-stone-50 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleUpdateQuantity(item.product.id, -1)}
                          className="px-3.5 py-2 text-base text-stone-600 font-black hover:bg-stone-200 rounded-l-lg cursor-pointer"
                        >
                          -
                        </button>
                        <CartQuantityInput
                          quantity={item.quantity}
                          max={item.product.stock}
                          onCommit={(qty) => handleSetQuantity(item.product.id, qty)}
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateQuantity(item.product.id, 1)}
                          className="px-3.5 py-2 text-base text-stone-600 font-black hover:bg-stone-200 rounded-r-lg cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      {/* INLINE EDITABLE PRICE INPUT (O'sha joyning o'zida narxni tahrirlash) */}
                      <div className="flex items-center gap-1">
                        <Edit3 className="w-3 h-3 text-stone-400 shrink-0" />
                        <input
                          type="number"
                          step={cartCurrency === 'USD' ? 'any' : '1'}
                          min="0"
                          value={item.unitPrice || ''}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => handleUpdatePrice(item.product.id, Number(e.target.value))}
                          className="w-24 px-1.5 py-1.5 bg-white border border-stone-300 rounded-md text-right font-black text-sm text-stone-950 focus:ring-1 focus:ring-amber-400"
                          title="Narxni o'sha joyning o'zida tahrirlash"
                        />
                        <span className="text-[10px] text-stone-500 font-bold">{cartCurrency === 'USD' ? '$' : "so'm"}</span>
                      </div>

                      {/* Total line item revenue */}
                      <div className="text-right shrink-0">
                        <div className="font-black text-stone-900 text-sm">
                          {formatMoney(roundMoney(item.quantity * item.unitPrice, cartCurrency), cartCurrency)}
                        </div>
                      </div>
                    </div>

                    {/* Quick Optom & Chakana snap buttons for this item */}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] text-stone-400">Tezkor:</span>
                      <button
                        type="button"
                        onClick={() => handleUpdatePrice(item.product.id, optomPrice)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          item.unitPrice === optomPrice
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-stone-100 hover:bg-stone-200 border-stone-200 text-stone-700'
                        }`}
                      >
                        Optom: {formatMoney(optomPrice, cartCurrency)}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdatePrice(item.product.id, chakanaPrice)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          item.unitPrice === chakanaPrice
                            ? 'bg-amber-400 border-amber-500 text-stone-950'
                            : 'bg-stone-100 hover:bg-stone-200 border-stone-200 text-stone-700'
                        }`}
                      >
                        Chakana: {formatMoney(chakanaPrice, cartCurrency)}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {mobileTab === 'cart' && cart.length > 0 && (
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => setMobileTab('payment')}
              className={`lg:hidden sticky bottom-16 z-20 w-full py-3.5 rounded-xl text-base font-black flex items-center justify-center gap-2 ${
                cart.length > 0
                  ? 'bg-amber-400 text-stone-950 shadow-lg active:bg-amber-300'
                  : 'bg-stone-200 text-stone-400 cursor-not-allowed'
              }`}
            >
              <Wallet className="w-5 h-5" />
              To‘lovga o‘tish · {formatMoney(grandTotalRevenue, cartCurrency)}
            </button>
          )}

          {/* Checkout Form */}
          {cart.length > 0 && <form onSubmit={handleFinalizeSale} className={`${mobileTab === 'payment' ? 'block' : 'hidden'} lg:flex border-t border-stone-100 pt-3 space-y-3 text-xs lg:flex-col lg:space-y-0 lg:gap-3 lg:flex-1 lg:min-h-0`}>
            <div className="space-y-3">
            {/* Customer & Delivery / Destination Information (Kimga & Qayerga) with CRM Memory & Debt Auto-Detection */}
            <div className="p-3.5 bg-amber-50/60 rounded-2xl border border-amber-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-amber-700" />
                  <span>1. Mijozni tanlang</span>
                </span>
              </div>

              {!customerEditorOpen && <div className="flex items-center justify-between gap-2"><div><strong className="block text-sm">{customerName}</strong><span className="text-xs text-stone-600">{customerPhone}</span></div><button type="button" onClick={() => {setCustomerEditorOpen(true);setCustomerName('');setCustomerPhone('+998 ');setCashReceived(0);setShowCustomerDropdown(true);}} className="rounded-lg border border-amber-400 bg-white px-3 py-2 font-bold">Almashtirish</button></div>}
              {customerEditorOpen && <>
              {/* Quick Customer Selection Chips */}
              {quickCustomers.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold text-stone-500 mb-1.5 flex items-center gap-1">
                    <History className="w-3 h-3 text-stone-400" />
                    <span>Tezkor tanlash</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {quickCustomers.map((c) => {
                      const cDebtTotal = c.debtUZS + c.debtUSD;
                      const isSelected = normalizeSearchText(customerName) === normalizeSearchText(c.name);

                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => handleSelectCustomer(c)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                            isSelected
                              ? 'bg-amber-400 text-stone-950 ring-2 ring-amber-500 shadow-xs'
                              : cDebtTotal > 0
                              ? 'bg-red-50 hover:bg-red-100 text-red-800 border border-red-200'
                              : 'bg-white hover:bg-stone-100 text-stone-800 border border-stone-200'
                          }`}
                        >
                          <span>{c.name}</span>
                          {cDebtTotal > 0 ? (
                            <span className="px-1.5 py-0.2 bg-red-200 text-red-900 text-[10px] rounded font-black">
                              ⚠️ {optionDebtLabel(c)} qarz
                            </span>
                          ) : (
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          )}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerName('');
                        setPaymentMethod('naqd');
                        setCashReceived(0);
                        setCustomerPhone('+998 ');
                        setCustomerAddress('Do\'kondan olib ketildi (Paxtaobod)');
                        setShowCustomerDropdown(false);
                      }}
                      className="px-2 py-1 bg-stone-100 hover:bg-stone-200 text-stone-600 rounded-lg text-[11px] font-semibold cursor-pointer"
                    >
                      Naqd · oddiy mijoz
                    </button>
                  </div>
                </div>
              )}

              {/* Customer Name Input with Autocomplete */}
              <div className="relative">
                <label className="text-[10px] font-bold text-stone-700 block mb-1">
                  Mijoz ismi — nasiya uchun majburiy
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    placeholder="Mijozni qidiring yoki yangi ism yozing"
                    value={customerName}
                    onFocus={() => setShowCustomerDropdown(true)}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      setCustomerPhone('+998 ');
                      setCustomerAddress('Do‘kondan olib ketildi (Paxtaobod)');
                      setShowCustomerDropdown(true);
                      // Tanlangan mijozning telefoni boshqa ismga o'tib ketmasin
                      // (aks holda yangi nasiya o'sha mijozning qarziga yozilib qoladi).
                      if (autoPhoneName && normalizeSearchText(e.target.value) !== autoPhoneName) {
                        setCustomerPhone('+998 ');
                        setAutoPhoneName('');
                      }
                    }}
                    className={`w-full pl-8 pr-8 bg-white rounded-lg font-black uppercase tracking-wide focus:outline-none focus:ring-2 focus:ring-amber-400 placeholder:normal-case placeholder:font-semibold placeholder:tracking-normal placeholder:text-xs ${customerName.trim() ? 'py-2 text-lg text-red-700 border-2 border-red-500' : 'py-1.5 text-sm text-stone-900 border border-stone-300'}`}
                  />
                  {customerName && (
                    <button
                      type="button"
                      onClick={() => setShowCustomerDropdown(!showCustomerDropdown)}
                      className="absolute right-2 top-2 text-stone-400 hover:text-stone-600 p-0.5"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Autocomplete Dropdown */}
                {showCustomerDropdown && matchingCustomers.length === 0 && normalizeSearchText(customerName).length >= 2 && normalizeSearchText(customerName) !== 'dokon mijozi' && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-stone-200 rounded-xl shadow-lg z-30 px-3 py-2 text-[11px] text-stone-500">
                    {remoteSearching ? 'Qidirilmoqda…' : `«${customerName.trim()}» topilmadi — yangi xaridor sifatida eslab qolinadi.`}
                  </div>
                )}
                {showCustomerDropdown && matchingCustomers.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-stone-200 rounded-xl shadow-lg z-30 max-h-48 overflow-y-auto divide-y divide-stone-100">
                    <div className="px-3 py-1.5 bg-stone-50 text-[10px] font-bold text-stone-500 flex justify-between items-center">
                      <span>Topilgan xaridorlar ({matchingCustomers.length})</span>
                      <button
                        type="button"
                        onClick={() => setShowCustomerDropdown(false)}
                        className="text-stone-400 hover:text-stone-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    {matchingCustomers.map((c) => {
                      const cDebtTotal = c.debtUZS + c.debtUSD;

                      return (
                        <div
                          key={c.key}
                          onClick={() => handleSelectCustomer(c)}
                          className="px-3 py-2 hover:bg-amber-50/70 cursor-pointer flex items-center justify-between transition-colors"
                        >
                          <div>
                            <div className="font-bold text-xs text-stone-900 flex items-center gap-1.5">
                              <span>{c.name}</span>
                              {c.phone && <span className="text-[10px] text-stone-500 font-normal">({c.phone})</span>}
                            </div>
                            <div className="text-[10px] text-stone-500 flex items-center gap-1 mt-0.5">
                              <MapPin className="w-2.5 h-2.5 text-stone-400" />
                              <span className="truncate max-w-[200px]">{c.address || 'Manzil ko\'rsatilmagan'}</span>
                            </div>
                          </div>
                          {cDebtTotal > 0 ? (
                            <span className="px-2 py-0.5 bg-red-100 text-red-700 text-[10px] font-black rounded-md shrink-0">
                              ⚠️ {optionDebtLabel(c)} qarz
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-bold rounded-md shrink-0">
                              Toza
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-stone-600 block mb-1">
                    Telefon raqami
                  </label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      placeholder="+998 90 123 45 67"
                      value={customerPhone}
                      onChange={(e) => { setCustomerPhone(e.target.value); setAutoPhoneName(''); }}
                      className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-amber-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-stone-600 block mb-1">
                    Manzil *
                  </label>
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      required
                      placeholder="Masalan: Paxtaobod, Dehqon bozori 12-do'kon"
                      value={customerAddress}
                      onChange={(e) => setCustomerAddress(e.target.value)}
                      className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-bold text-stone-900 focus:outline-none focus:ring-1 focus:ring-amber-400"
                    />
                  </div>
                </div>
              </div>

              </>}
              {/* AUTOMATIC DEBT DETECTION BANNER */}
              {customerDebtInfo.activeDebts.length > 0 ? (
                <div className="p-3 bg-red-50 border-2 border-red-500 rounded-xl space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-red-800 font-black text-xs">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>Mijozning avvalgi qarzi</span>
                    </div>
                    <span className="px-2.5 py-0.5 bg-red-600 text-white rounded-full font-black text-xs whitespace-nowrap shadow-xs">
                      {debtLabel(customerDebtInfo.activeDebts)}
                    </span>
                  </div>

                  {/* Action to accept debt payment right here */}
                  {onQuickPayPastDebt && showAdditional && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-red-700 font-semibold">
                        Mijoz eski qarzini ham to'lamoqchimi?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const targetDebt = customerDebtInfo.activeDebts[0];
                          setSelectedDebtToPay(targetDebt);
                          setQuickPayAmount(targetDebt.remainingAmount);
                        }}
                        className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg flex items-center gap-1 shadow-xs cursor-pointer transition-colors"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Eski qarzni so'ndirish</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : customerDebtInfo.customerRecord ? (
                <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-800">
                  <span className="flex items-center gap-1.5 font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Mijoz tekshirildi: Avvalgi qarzlari yo'q (Toza)</span>
                  </span>
                  <span className="text-[10px] text-emerald-600 font-semibold">Doimiy mijoz</span>
                </div>
              ) : null}

            </div>

            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-1"><strong className="block text-sm">{paymentMethod === 'nasiya' ? 'NASIYA SAVDOSI' : 'TO‘LANGAN SAVDO'}</strong>{customerName.trim() ? <p className="text-2xl font-black uppercase tracking-wide text-red-700 break-words leading-tight">{customerName.trim()}</p> : <p className={`text-sm font-bold ${paymentMethod === 'nasiya' ? 'text-red-600' : 'text-stone-500'}`}>Mijoz tanlanmagan</p>}<p className="text-xs">{paymentMethod === 'nasiya' ? 'To‘lanmagan summa shu mijoz qarziga qo‘shiladi.' : 'To‘lov usulini tekshiring.'}</p></div>
            {/* Payment Method Selector */}
            <div>
              <label className="block font-semibold text-stone-700 mb-1">
                To'lov turi
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { id: 'nasiya', label: 'Nasiya' },
                  { id: 'naqd', label: 'Naqd' },
                  { id: 'click_payme', label: 'Click' },
                  { id: 'uzum', label: 'Uzum' },
                  { id: 'aralash', label: 'Aralash' }
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => { setPaymentMethod(m.id as PaymentMethod); setCashReceived(0); setSplitCash(0); setSplitClick(0); setSaleError(''); }}
                    aria-pressed={paymentMethod === m.id}
                    className={`py-2 text-xs rounded-lg font-black text-center cursor-pointer transition-colors ${
                      paymentMethod === m.id
                        ? m.id === 'nasiya'
                          ? 'bg-red-500 text-white'
                          : 'bg-stone-950 text-white'
                        : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {isSplitPayment && (
              <div className="p-3 bg-sky-50 rounded-xl border border-sky-200 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: 'split-cash', label: 'Naqd', value: splitCash, set: (v: number) => { setSplitCash(v); setSplitClick(Math.max(0, roundMoney(grandTotalRevenue - v, cartCurrency))); } },
                    { id: 'split-click', label: 'Click', value: splitClick, set: (v: number) => { setSplitClick(v); setSplitCash(Math.max(0, roundMoney(grandTotalRevenue - v, cartCurrency))); } }
                  ]).map((f) => (
                    <label key={f.id} htmlFor={f.id} className="space-y-1 block">
                      <span className="font-semibold text-stone-700">{f.label}</span>
                      <input
                        id={f.id}
                        type="number"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={f.value || ''}
                        onChange={(e) => { f.set(Math.max(0, Number(e.target.value) || 0)); setSaleError(''); }}
                        className="w-full px-2 py-2 bg-white border border-stone-300 rounded-lg text-right font-black text-stone-900 text-sm focus:outline-none focus:ring-1 focus:ring-sky-400"
                      />
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-stone-600">Bittasini yozsangiz, ikkinchisi chek summasidan avtomatik hisoblanadi.</p>
                {splitError && (splitCash > 0 || splitClick > 0) && <p className="text-[11px] font-bold text-red-700">{splitError}</p>}
              </div>
            )}

            {/* If Cash or partial payment: Amount Received & Auto-Debt Logic (1-talab) */}
            {!isSplitPayment && <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 space-y-2">
              <div className="space-y-1.5">
                <label htmlFor="checkout-paid" className="font-semibold text-stone-700">
                  {paymentMethod === 'nasiya' ? "Avans (ixtiyoriy)" : "To'langan summa"}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="checkout-paid"
                    type="number"
                    step={cartCurrency === 'USD' ? 'any' : '1'}
                    placeholder={paymentMethod === 'nasiya' ? '0' : String(grandTotalRevenue)}
                    value={cashReceived || ''}
                    min="0"
                    onChange={(e) => {
                      const nextAmount = Math.max(0, Number(e.target.value));
                      setCashReceived(nextAmount);
                    }}
                    className="min-w-0 flex-1 px-2 py-2 bg-white border border-stone-300 rounded-lg text-right font-black text-stone-900 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                  <span className="text-[10px] text-stone-500 font-bold">{cartCurrency === 'USD' ? '$' : "so'm"}</span>
                </div>
              </div>

              {(customerDebtInfo.totalDebt !== 0 || unpaidRemaining > 0 || changeAmount > 0) && (
                <div className="space-y-1 border-t border-stone-200 pt-2 font-bold">
                  {customerDebtInfo.totalDebt !== 0 && (
                    <div className={`flex justify-between gap-2 ${customerDebtInfo.totalDebt < 0 ? 'text-emerald-700' : ''}`}>
                      <span>{customerDebtInfo.totalDebt < 0 ? 'Mijoz haqqi (oldin ortiqcha bergan)' : 'Avvalgi qarz'}</span>
                      <span>{formatMoney(customerDebtInfo.totalDebt, cartCurrency)}</span>
                    </div>
                  )}
                  {unpaidRemaining > 0 && (
                    <div className="flex justify-between gap-2 text-red-700">
                      <span>Nasiyaga yoziladi</span>
                      <span>{formatMoney(unpaidRemaining, cartCurrency)}</span>
                    </div>
                  )}
                  {customerDebtInfo.totalDebt !== 0 && unpaidRemaining > 0 && (
                    <div className={`flex justify-between gap-2 ${customerDebtInfo.totalDebt + unpaidRemaining < 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      <span>{customerDebtInfo.totalDebt + unpaidRemaining < 0 ? 'Qolgan haqqi' : 'Jami qarz'}</span>
                      <span>{formatMoney(roundMoney(customerDebtInfo.totalDebt + unpaidRemaining, cartCurrency), cartCurrency)}</span>
                    </div>
                  )}
                  {changeAmount > 0 && (
                    <div className="flex justify-between gap-2 text-emerald-700">
                      <span>Qaytim</span>
                      <span>{formatMoney(changeAmount, cartCurrency)}</span>
                    </div>
                  )}
                </div>
              )}

            </div>}

            {/* Optional checkout details */}
            <button
              type="button"
              onClick={() => setShowAdditional((current) => !current)}
              aria-expanded={showAdditional}
              className="w-full flex items-center justify-between gap-3 p-3 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-xl text-left transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-lg bg-stone-900 text-amber-400 flex items-center justify-center">
                  <SlidersHorizontal className="w-4 h-4" />
                </span>
                <span>
                  <span className="block text-xs font-black text-stone-900">Qo'shimcha</span>
                  <span className="block text-[10px] text-stone-500">Chegirma, izoh va chek sozlamalari</span>
                </span>
              </span>
              <ChevronDown className={`w-4 h-4 text-stone-500 transition-transform ${showAdditional ? 'rotate-180' : ''}`} />
            </button>

            {/* Skitka (Chegirma qilish) - 5-talab */}
            {showAdditional && <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-stone-800 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5 text-amber-600" />
                  <span>Chegirma</span>
                </span>
                <div className="flex items-center bg-stone-200/80 p-0.5 rounded-lg text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setDiscountType('som')}
                    className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                      discountType === 'som' ? 'bg-white text-stone-950 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    {cartCurrency === 'USD' ? 'Dollarda' : "So'mda"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('foiz')}
                    className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                      discountType === 'foiz' ? 'bg-white text-stone-950 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    % Foizda
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder={discountType === 'som' ? (cartCurrency === 'USD' ? 'Chegirma dollarda (masalan: 2.5)' : "Chegirma so'mda (masalan: 15 000)") : "Chegirma foizda (masalan: 5)"}
                    value={discountValue || ''}
                    onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                    className="w-full px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-bold text-stone-900 focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-stone-400">
                    {discountType === 'som' ? (cartCurrency === 'USD' ? '$' : "so'm") : '%'}
                  </span>
                </div>
                {discountAmount > 0 && (
                  <div className="px-2 py-1 bg-emerald-100 border border-emerald-300 text-emerald-800 rounded-lg font-black text-xs shrink-0">
                    -{formatMoney(discountAmount, cartCurrency)}
                  </div>
                )}
              </div>
            </div>}

            {showAdditional && (
              <div className="p-3 bg-stone-50 rounded-xl border border-stone-200">
                <label className="text-[10px] font-bold text-stone-700 block mb-1">
                  Qo'shimcha izoh
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  placeholder="Savdo yoki mijoz haqida ixtiyoriy izoh..."
                  className="w-full resize-none px-2.5 py-2 bg-white border border-stone-300 rounded-lg text-xs text-stone-900 focus:outline-none focus:ring-1 focus:ring-amber-400"
                />
              </div>
            )}

            {/* Chek va Nakladnoy Sozlamalari (Receipt & Order List Options) */}
            {showAdditional && <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 space-y-2.5">
              <p className="font-bold text-stone-800">Chekdagi narxlar</p>

              {/* Price View Mode Toggle Buttons */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-white rounded-lg border border-stone-200">
                <button
                  type="button"
                  onClick={() => setReceiptPriceView(true)}
                  className={`py-1.5 px-2 rounded-md text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    receiptPriceView
                      ? 'bg-amber-400 text-stone-950 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 hover:bg-stone-50'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Narxlar bilan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptPriceView(false)}
                  className={`py-1.5 px-2 rounded-md text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    !receiptPriceView
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-stone-600 hover:text-stone-900 hover:bg-stone-50'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Narxlarsiz</span>
                </button>
              </div>

              {/* Auto Print Checkbox */}
              <label className="flex items-center gap-2 pt-2 border-t border-stone-200/80 cursor-pointer text-xs font-bold text-stone-700 hover:text-stone-900 transition-colors">
                <input
                  type="checkbox"
                  checked={autoPrintReceipt}
                  onChange={(e) => setAutoPrintReceipt(e.target.checked)}
                  className="w-4 h-4 text-amber-500 rounded border-stone-300 focus:ring-amber-400 cursor-pointer accent-amber-500"
                />
                <Printer className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                <span>Sotuvdan keyin chekni ochish</span>
              </label>
            </div>}

            </div>
            {/* Sale action panel: notebookda savat pastida qotib turadi, tarkibni yopmaydi */}
            {saleError && (
              <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                {saleError}
              </div>
            )}
            {checkoutCustomerError && <p role="alert" className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs font-bold text-amber-900">{checkoutCustomerError}</p>}
            <div className="sticky bottom-16 lg:static lg:shrink-0 z-20 p-3 bg-stone-950/95 backdrop-blur rounded-2xl border border-stone-700 shadow-2xl space-y-2 lg:space-y-0 lg:flex lg:items-center lg:gap-3">
              <div className="flex items-center justify-between gap-3 text-white lg:flex-col lg:items-start lg:justify-center lg:gap-0 lg:min-w-[40%]">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-stone-400 font-bold">
                    Jami
                  </div>
                  <div className="text-lg font-black text-amber-400">{formatMoney(grandTotalRevenue, cartCurrency)}</div>
                </div>
              </div>
              <button
                type="submit"
                disabled={cart.length === 0 || isSubmittingSale || !!checkoutCustomerError || !!splitError}
                className={`w-full lg:flex-1 py-3.5 rounded-xl font-black text-lg flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  cart.length > 0 && !isSubmittingSale && !checkoutCustomerError && !splitError
                    ? 'bg-amber-400 hover:bg-amber-300 text-stone-950 shadow-md active:scale-[0.99]'
                    : 'bg-stone-700 text-stone-400 cursor-not-allowed'
                }`}
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>{isSubmittingSale ? 'VPSga saqlanmoqda…' : unpaidRemaining > 0 ? 'Nasiyaga yozish' : 'To‘lovni tasdiqlash'}</span>
              </button>
            </div>
          </form>}
        </div>
      </div>

      <DailySalesPanel movements={historyMovements || recentChiqimMovements} onPrint={onPrintReceipt} />

      {/* Printable Receipt Modal */}
      {receiptToPrint && (
        <PrintReceiptModal
          receipt={receiptToPrint}
          autoPrint={printOnOpen}
          showPrices={receiptPriceView}
          onToggleShowPrices={(val) => setReceiptPriceView(val)}
          onClose={() => { setReceiptToPrint(null); setPrintOnOpen(false); }}
        />
      )}

      {/* Quick Pay Past Debt Modal */}
      {selectedDebtToPay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2 text-stone-900 font-black">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>Eski Qarzni Qabul Qilish (So'ndirish)</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDebtToPay(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 space-y-1 text-xs">
              <div className="flex justify-between text-stone-600">
                <span>Xaridor:</span>
                <span className="font-bold text-stone-900">{selectedDebtToPay.customerName}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Izoh / Tovar:</span>
                <span className="font-medium text-stone-800">{selectedDebtToPay.notes || "Aksessuarlar nasiyasi"}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Qolgan jami qarz:</span>
                <span className="font-black text-red-600 text-sm">{formatMoney(selectedDebtToPay.remainingAmount, currencyOf(selectedDebtToPay))}</span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  Qabul qilinayotgan summa ({currencyOf(selectedDebtToPay) === 'USD' ? '$' : "so'm"}) *
                </label>
                <input
                  type="number"
                  min={currencyOf(selectedDebtToPay) === 'USD' ? '0.01' : '1'}
                  max={selectedDebtToPay.remainingAmount}
                  step={currencyOf(selectedDebtToPay) === 'USD' ? 'any' : '1'}
                  value={quickPayAmount || ''}
                  onChange={(e) => setQuickPayAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl font-black text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                />
                <div className="flex gap-1.5 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setQuickPayAmount(selectedDebtToPay.remainingAmount)}
                    className="px-2 py-0.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded text-[11px] font-bold cursor-pointer"
                  >
                    Barchasini yopish ({formatMoney(selectedDebtToPay.remainingAmount, currencyOf(selectedDebtToPay))})
                  </button>
                  {selectedDebtToPay.remainingAmount > (currencyOf(selectedDebtToPay) === 'USD' ? 10 : 50000) && (
                    <button
                      type="button"
                      onClick={() => setQuickPayAmount(roundMoney(selectedDebtToPay.remainingAmount / 2, currencyOf(selectedDebtToPay)))}
                      className="px-2 py-0.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded text-[11px] font-bold cursor-pointer"
                    >
                      Yarmini to'lash
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  To'lov usuli:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickPayMethod('naqd')}
                    className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      quickPayMethod === 'naqd'
                        ? 'bg-amber-400 text-stone-950 border-amber-500 shadow-xs'
                        : 'bg-stone-50 text-stone-600 border-stone-200'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Naqd pul</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickPayMethod('click_payme')}
                    className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                      quickPayMethod === 'click_payme'
                        ? 'bg-blue-600 text-white border-blue-700 shadow-xs'
                        : 'bg-stone-50 text-stone-600 border-stone-200'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Click / Payme</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                disabled={!quickPayAmount || quickPayAmount <= 0}
                onClick={() => {
                  if (onQuickPayPastDebt && selectedDebtToPay) {
                    onQuickPayPastDebt(selectedDebtToPay.id, quickPayAmount, quickPayMethod);
                    setSelectedDebtToPay(null);
                  }
                }}
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer shadow-xs disabled:opacity-50"
              >
                To'lovni Qabul Qilish &amp; Qarzni Kamaytirish
              </button>
              <button
                type="button"
                onClick={() => setSelectedDebtToPay(null)}
                className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold text-xs rounded-xl cursor-pointer"
              >
                Bekor qilish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
