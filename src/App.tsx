import { OfflineDevicePanel } from './components/OfflineDevicePanel';
import { InventoryView } from './components/InventoryView';
import { TelegramBackupPanel } from './components/TelegramBackupPanel';
import { DebtPaymentsView } from './components/DebtPaymentsView';
import { browserSnapshot, mergeBrowserSnapshot } from './utils/browserSync';
import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { Product, StockMovement, DebtRecord, PaymentMethod, SaleReceiptData, CustomerProfile, SupplierDebtRecord, StoreSettings, AuthUser, Currency } from './types';
import { currencyOf, roundMoney, sumByCurrency } from './utils/money';
import { formatMoney } from './utils/formatters';
import { 
  INITIAL_PRODUCTS, 
  INITIAL_MOVEMENTS, 
  INITIAL_DEBTS, 
  INITIAL_CUSTOMERS,
  INITIAL_SUPPLIER_DEBTS,
  DEFAULT_CATEGORIES,
  STORE_INFO 
} from './data/initialData';
import { Header, AccountingTab } from './components/Header';
import { CompactSidebar as Sidebar } from './components/CompactSidebar';
import { CompactTopNavbar as TopNavbar } from './components/CompactTopNavbar';
import { DailyReportView } from './components/DailyReportView';
import { KirimFormView } from './components/KirimFormView';
import { ChiqimFormView, type PresetOrder } from './components/ChiqimFormView';

import { StockBalanceView } from './components/StockBalanceView';
import { DebtsView } from './components/DebtsView';


import { PrintReceiptModal } from './components/PrintReceiptModal';
import { PWAInstallModal } from './components/PWAInstallModal';
import { VazvratModal } from './components/VazvratModal';
import { WorkerReturnModal } from './components/WorkerReturnModal';
import { WorkerDebtPanel } from './components/WorkerDebtPanel';

import type { PdfReportType } from './components/PdfReportModal';





import { LoginScreen } from './components/LoginScreen';

import { CashExpensePanel } from './components/CashExpensePanel';
import { CashShiftPanel } from './components/CashShiftPanel';
import { CustomersPanel } from './components/CustomersPanel';


import { OnlineOrder, OnlineOrderStatus } from './types';
import { playCashRegisterChime } from './utils/audioAlert';
import { customerDebtTotal, customerNetBalance, saleAccounting, movementPaymentSummary, clampDebtPayment, applyDebtPayment, applyCustomerCredit, makeCustomerCredit, planCustomerPayment, sameCustomerDebts } from './utils/saleAccounting';

// Deploydan keyin ochiq qolgan eski sahifa endi serverda yo'q eski bo'lim faylini so'raydi va
// bo'lim ochilmay qoladi. Shunda sahifa bir marta o'zi yangilanib, yangi versiyani oladi.
const CHUNK_RELOAD_KEY = 'mp_chunk_reload_at';
const reloadOnStaleChunk = <T,>(load: () => Promise<T>) => () => load().then((mod) => {
  try { sessionStorage.removeItem(CHUNK_RELOAD_KEY); } catch { /* ignore */ }
  return mod;
}, (err) => {
  let last = 0;
  try { last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY)) || 0; } catch { /* ignore */ }
  if (Date.now() - last > 30_000) {
    try { sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now())); } catch { /* ignore */ }
    window.location.reload();
    return new Promise<T>(() => undefined);
  }
  throw err;
});

// Kamdan-kam ochiladigan og'ir bo'limlar faqat kerak bo'lganda yuklanadi.
const lazyLoaders = {
  ExcelImportModal: () => import('./components/ExcelImportModal'),
  PdfReportModal: () => import('./components/PdfReportModal'),
  PhotoKirimModal: () => import('./components/PhotoKirimModal'),
  ApiIntegrationModal: () => import('./components/ApiIntegrationModal'),
  AiAnalystView: () => import('./components/AiAnalystView'),
  TelegramMiniAppView: () => import('./components/TelegramMiniAppView'),
  TelegramOrdersManagementView: () => import('./components/TelegramOrdersManagementView'),
  WorkerManagement: () => import('./components/WorkerManagement'),
  ReportsDashboard: () => import('./components/ReportsDashboard'),
  TechnicianServiceView: () => import('./components/TechnicianServiceView'),
  SupplierDebtsView: () => import('./components/SupplierDebtsView'),
  HisobchiPanelView: () => import('./components/HisobchiPanelView'),
  MovementJournalView: () => import('./components/MovementJournalView'),
  PromoCatalogModal: () => import('./components/PromoCatalogModal'),
};
const ExcelImportModal = lazy(() => reloadOnStaleChunk(lazyLoaders.ExcelImportModal)().then((m) => ({ default: m.ExcelImportModal })));
const PdfReportModal = lazy(() => reloadOnStaleChunk(lazyLoaders.PdfReportModal)().then((m) => ({ default: m.PdfReportModal })));
const PhotoKirimModal = lazy(() => reloadOnStaleChunk(lazyLoaders.PhotoKirimModal)().then((m) => ({ default: m.PhotoKirimModal })));
const ApiIntegrationModal = lazy(() => reloadOnStaleChunk(lazyLoaders.ApiIntegrationModal)().then((m) => ({ default: m.ApiIntegrationModal })));
const AiAnalystView = lazy(() => reloadOnStaleChunk(lazyLoaders.AiAnalystView)().then((m) => ({ default: m.AiAnalystView })));
const TelegramMiniAppView = lazy(() => reloadOnStaleChunk(lazyLoaders.TelegramMiniAppView)().then((m) => ({ default: m.TelegramMiniAppView })));
const TelegramOrdersManagementView = lazy(() => reloadOnStaleChunk(lazyLoaders.TelegramOrdersManagementView)().then((m) => ({ default: m.TelegramOrdersManagementView })));
const WorkerManagement = lazy(() => reloadOnStaleChunk(lazyLoaders.WorkerManagement)().then((m) => ({ default: m.WorkerManagement })));
const ReportsDashboard = lazy(() => reloadOnStaleChunk(lazyLoaders.ReportsDashboard)().then((m) => ({ default: m.ReportsDashboard })));
const TechnicianServiceView = lazy(() => reloadOnStaleChunk(lazyLoaders.TechnicianServiceView)().then((m) => ({ default: m.TechnicianServiceView })));
const SupplierDebtsView = lazy(() => reloadOnStaleChunk(lazyLoaders.SupplierDebtsView)().then((m) => ({ default: m.SupplierDebtsView })));
const HisobchiPanelView = lazy(() => reloadOnStaleChunk(lazyLoaders.HisobchiPanelView)().then((m) => ({ default: m.HisobchiPanelView })));
const MovementJournalView = lazy(() => reloadOnStaleChunk(lazyLoaders.MovementJournalView)().then((m) => ({ default: m.MovementJournalView })));
const PromoCatalogModal = lazy(() => reloadOnStaleChunk(lazyLoaders.PromoCatalogModal)().then((m) => ({ default: m.PromoCatalogModal })));
/** Kirgandan keyin bo'sh vaqtda qolgan bo'limlarni oldindan yuklab qo'yadi (keyin darhol ochiladi). */
const prefetchLazyViews = () => {
  Object.values(lazyLoaders).forEach((load, i) => setTimeout(() => { void load().catch(() => undefined); }, i * 150));
  void import('./utils/pdfGenerator').catch(() => undefined);
};
import { 
  RotateCcw, Smartphone, ShieldCheck, HelpCircle, Monitor, Lock, ShieldAlert,
  ShoppingBag, ArrowDownLeft, Package, BookOpen, SlidersHorizontal, X, Truck, BarChart3, Calculator, FileText, KeyRound, FileSpreadsheet, Camera, Code2, Sparkles, Users, LogOut,
  Wallet, ClipboardCheck
} from 'lucide-react';

const STORAGE_KEYS = {
  PRODUCTS: 'pb_beeline_products_v2',
  MOVEMENTS: 'pb_beeline_movements_v2',
  DEBTS: 'pb_beeline_debts_v2',
  SUPPLIER_DEBTS: 'pb_beeline_supplier_debts_v2',
  CUSTOMERS: 'pb_beeline_customers_v2',
  STORE_INFO: 'pb_beeline_store_info_v2',
  CATEGORIES: 'pb_beeline_categories_v2'
};

const DEMO_PRODUCT_KEYS = new Set(
  INITIAL_PRODUCTS.map(product => `${product.id}\u0000${product.barcode}\u0000${product.name}`)
);
const DEMO_MOVEMENT_IDS = new Set(INITIAL_MOVEMENTS.map(item => item.id));
const DEMO_DEBT_IDS = new Set(INITIAL_DEBTS.map(item => item.id));
const DEMO_SUPPLIER_DEBT_IDS = new Set(INITIAL_SUPPLIER_DEBTS.map(item => item.id));
const DEMO_CUSTOMER_IDS = new Set(INITIAL_CUSTOMERS.map(item => item.id));

const removeDemoProducts = (list: Product[]): Product[] => list.filter(product =>
  !DEMO_PRODUCT_KEYS.has(`${product.id}\u0000${product.barcode}\u0000${product.name}`)
);
const removeDemoMovements = (list: StockMovement[]) => list.filter(item => !DEMO_MOVEMENT_IDS.has(item.id));
const removeDemoDebts = (list: DebtRecord[]) => list.filter(item => !DEMO_DEBT_IDS.has(item.id));
const removeDemoSupplierDebts = (list: SupplierDebtRecord[]) => list.filter(item => !DEMO_SUPPLIER_DEBT_IDS.has(item.id));
const removeDemoCustomers = (list: CustomerProfile[]) => list.filter(item => !DEMO_CUSTOMER_IDS.has(item.id));

// Keep the browser's order history when the Render free instance restarts,
// while letting the newest server copy win for status/print changes.
const mergeOnlineOrders = (localOrders: OnlineOrder[], serverOrders: OnlineOrder[]): OnlineOrder[] => {
  const merged = new Map<string, OnlineOrder>();
  localOrders.forEach(order => merged.set(order.id, order));
  serverOrders.forEach(order => merged.set(order.id, order));
  return Array.from(merged.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
};

// Brauzer xotirasi (~5 MB) to'lsa setItem xato otadi va butun dastur yiqiladi.
// Server — asosiy manba, bu yerdagi nusxa faqat kesh: sig'masa eng katta
// keshni (harakatlar tarixi) bo'shatib qayta urinamiz, bo'lmasa shu kalitni tashlaymiz.
const saveLocal = (key: string, value: unknown) => {
  const json = JSON.stringify(value);
  try {
    localStorage.setItem(key, json);
    return;
  } catch { /* sig'madi */ }
  try {
    if (key !== STORAGE_KEYS.MOVEMENTS) localStorage.removeItem(STORAGE_KEYS.MOVEMENTS);
    localStorage.removeItem(key);
    localStorage.setItem(key, json);
  } catch {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
    console.warn(`localStorage to'ldi: ${key} keshga yozilmadi (ma'lumot serverda saqlanadi)`);
  }
};

const isLocalDevice = ['127.0.0.1', 'localhost'].includes(window.location.hostname) && window.location.port === '3318';
const canReachPos = () => isLocalDevice || navigator.onLine;

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(canReachPos());
  const isAdminUnlocked = authUser?.role === 'owner';
  const [isPromoOpen, setIsPromoOpen] = useState(false);
  useEffect(() => {
    if (!authUser) return;
    const timer = window.setTimeout(prefetchLazyViews, 2500);
    return () => window.clearTimeout(timer);
  }, [authUser?.id]);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pendingTab, setPendingTab] = useState<AccountingTab | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Notebook ekranida chap menyuni yig'ish (tanlov shu qurilmada eslab qolinadi; standart: kichik ekranda yig'ilgan)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mp_sidebar_collapsed');
      if (saved !== null) return saved === '1';
    } catch { /* localStorage mavjud emas */ }
    return typeof window !== 'undefined' && window.innerWidth < 1500;
  });
  const setSidebarCollapsedPersist = (value: boolean) => {
    setSidebarCollapsed(value);
    try { localStorage.setItem('mp_sidebar_collapsed', value ? '1' : '0'); } catch { /* ignore */ }
  };

  // If unlocked, default to 'report'; if locked for employee/cashier, default to 'chiqim'
  const [activeTabState, setActiveTabState] = useState<AccountingTab>('chiqim');
  // Ishchi faqat Kassa (sotuv) va Nasiya bo'limlarini ko'ra oladi. Boshqa bo'limga o'tishga urinish kassaga qaytaradi.
  const WORKER_TABS: AccountingTab[] = ['chiqim', 'debts', 'customers', 'kirim'];
  const [presetCustomer, setPresetCustomer] = useState<{ name: string; phone: string; address: string; nonce: number } | null>(null);
  const [presetOrder, setPresetOrder] = useState<PresetOrder | null>(null);
  const isWorkerUser = authUser?.role === 'worker';
  const activeTab: AccountingTab = isWorkerUser && !WORKER_TABS.includes(activeTabState) ? 'chiqim' : activeTabState;
  const setActiveTab = (tab: AccountingTab) =>
    setActiveTabState(authUser?.role === 'worker' && !WORKER_TABS.includes(tab) ? 'chiqim' : tab);
  const [activeReceiptToPrint, setActiveReceiptToPrint] = useState<SaleReceiptData | null>(null);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);

  // Vazvrat modal state
  const [isVazvratModalOpen, setIsVazvratModalOpen] = useState(false);
  const [isWorkerReturnOpen, setIsWorkerReturnOpen] = useState(false);
  const [vazvratInitialMovement, setVazvratInitialMovement] = useState<StockMovement | undefined>(undefined);

  // Excel / CSV bulk import modal state
  const [isExcelImportModalOpen, setIsExcelImportModalOpen] = useState(false);

  // AI Photo Kirim modal state (Camera + Gemini OCR)
  const [isPhotoKirimModalOpen, setIsPhotoKirimModalOpen] = useState(false);

  // PDF reports modal state
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [pdfReportType, setPdfReportType] = useState<PdfReportType>('out_of_stock');
  const handleOpenPdfReports = (type?: PdfReportType) => {
    setPdfReportType(type || 'out_of_stock');
    setIsPdfModalOpen(true);
  };

  // REST API & Tashqi Integratsiya modal holati
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [isSyncingWithServer, setIsSyncingWithServer] = useState(false);
  const serverSyncReadyRef = useRef(false);
  const applyingServerStateRef = useRef(false);
  const serverRevisionRef = useRef<string | null>(null);
  const syncBaseRef = useRef<any>(null);
  const syncCurrentRef = useRef<any>(null);
  const pushInFlightRef = useRef(false);
  const legacyHistoryImportedRef = useRef(false);
  const activeSessionRef = useRef(authUser);
  activeSessionRef.current = authUser;
  const pullSequenceRef = useRef(0);

  useEffect(() => {
    const update = () => setIsOnline(canReachPos());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/v1/auth/me', { signal: controller.signal })
      .then(async response => response.ok ? response.json() : null)
      .then(data => {
        if (data?.user && !controller.signal.aborted) {
          setAuthUser(data.user);
          setActiveTab(data.user.role === 'owner' ? 'report' : 'chiqim');
        }
      })
      .catch(() => undefined)
      .finally(() => { if (!controller.signal.aborted) setIsAuthLoading(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!authUser) return;
    let lastTouch = 0;
    const registerActivity = () => {
      const now = Date.now();
      if (canReachPos() && now - lastTouch > 30_000) {
        lastTouch = now;
        fetch('/api/v1/auth/touch', { method: 'POST' }).catch(() => undefined);
      }
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'online'];
    events.forEach(event => window.addEventListener(event, registerActivity, { passive: true }));
    registerActivity();
    return () => events.forEach(event => window.removeEventListener(event, registerActivity));
  }, [authUser]);

  // Telegram Mini App & Online Buyurtmalar holati
  const [onlineOrders, setOnlineOrders] = useState<OnlineOrder[]>(() => {
    const saved = localStorage.getItem('pb_beeline_online_orders_v1');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { console.error(e); }
    }
    return [];
  });

  const [autoPrintOnlineOrders, setAutoPrintOnlineOrders] = useState<boolean>(() => {
    const saved = localStorage.getItem('pb_beeline_autoprint');
    return saved !== null ? saved === 'true' : true;
  });

  const [audioAlertOnlineOrders, setAudioAlertOnlineOrders] = useState<boolean>(() => {
    const saved = localStorage.getItem('pb_beeline_audioalert');
    return saved !== null ? saved === 'true' : true;
  });

  const [autoPrintActiveReceipt, setAutoPrintActiveReceipt] = useState<boolean>(false);

  // Save online orders to localStorage
  useEffect(() => {
    saveLocal('pb_beeline_online_orders_v1', onlineOrders);
  }, [onlineOrders]);

  // Load state from localStorage or initial data
  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
    if (saved) {
      try {
        const parsed: Product[] = JSON.parse(saved);
        return removeDemoProducts(parsed).map((p) => ({
          ...p,
          wholesalePrice: p.wholesalePrice || Math.round((p.sellingPrice * 0.82) / 1000) * 1000
        }));
      } catch (e) { console.error(e); }
    }
    return [];
  });

  const [storeInfo, setStoreInfo] = useState<StoreSettings>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.STORE_INFO);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (
          !parsed.address ||
          parsed.name === "BEELINE CENTR" ||
          parsed.name === "Paxtaobod Beeline Aksessuarlar Markazi" ||
          parsed.phone === "+998 90 600 00 20"
        ) {
          return STORE_INFO;
        }
        const { adminPin: _legacyPin, ...safeParsed } = parsed;
        return {
          ...STORE_INFO,
          ...safeParsed
        };
      } catch (e) { console.error(e); }
    }
    return STORE_INFO;
  });

  const [categories, setCategories] = useState<string[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { console.error(e); }
    }
    const initialProdCats = INITIAL_PRODUCTS.map((p) => p.category);
    return Array.from(new Set([...DEFAULT_CATEGORIES, ...initialProdCats]));
  });

  const [movements, setMovements] = useState<StockMovement[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.MOVEMENTS);
    if (saved) {
      try { return removeDemoMovements(JSON.parse(saved)); } catch (e) { console.error(e); }
    }
    return [];
  });

  const [debts, setDebts] = useState<DebtRecord[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.DEBTS);
    if (saved) {
      try { return removeDemoDebts(JSON.parse(saved)); } catch (e) { console.error(e); }
    }
    return [];
  });

  const [supplierDebts, setSupplierDebts] = useState<SupplierDebtRecord[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.SUPPLIER_DEBTS);
    if (saved) {
      try { return removeDemoSupplierDebts(JSON.parse(saved)); } catch (e) { console.error(e); }
    }
    return [];
  });

  const [customers, setCustomers] = useState<CustomerProfile[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.CUSTOMERS);
    if (saved) {
      try { return removeDemoCustomers(JSON.parse(saved)); } catch (e) { console.error(e); }
    }
    return [];
  });

  // Sync with LocalStorage
  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    saveLocal(STORAGE_KEYS.PRODUCTS, products);
  }, [products, authUser?.role]);

  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    saveLocal(STORAGE_KEYS.CATEGORIES, categories);
  }, [categories, authUser?.role]);

  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    saveLocal(STORAGE_KEYS.MOVEMENTS, movements);
  }, [movements, authUser?.role]);

  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    saveLocal(STORAGE_KEYS.DEBTS, debts);
  }, [debts, authUser?.role]);

  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    saveLocal(STORAGE_KEYS.SUPPLIER_DEBTS, supplierDebts);
  }, [supplierDebts, authUser?.role]);

  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    saveLocal(STORAGE_KEYS.CUSTOMERS, customers);
  }, [customers, authUser?.role]);

  useEffect(() => {
    saveLocal(STORAGE_KEYS.STORE_INFO, storeInfo);
  }, [storeInfo]);

  // Ishchi kirganda shu qurilmada oldin saqlangan (rahbarga tegishli) ma'lumotlar o'chiriladi va ekranda qoldirilmaydi.
  useEffect(() => {
    if (authUser?.role !== 'worker') return;
    Object.values(STORAGE_KEYS).forEach(key => localStorage.removeItem(key));
    localStorage.removeItem('pb_beeline_online_orders_v1');
    setProducts([]);
    setMovements([]);
    setDebts([]);
    setSupplierDebts([]);
    setCustomers([]);
  }, [authUser?.id, authUser?.role]);

  // Serverdan eng so'nggi ma'lumotlarni tortib olish (Pull latest live data from server)
  // Har renderda butun holatni (minglab harakatlar) nusxalash telefonni qotirardi.
  // React holati o'zgarmas (immutable), shuning uchun havolalarning o'zi yetarli;
  // nusxa faqat birlashtirish yoki yuborish paytida olinadi.
  syncCurrentRef.current = { products, movements, debts, supplierDebts, categories, storeInfo };
  const fetchLatestStateFromServer = async (signal?: AbortSignal, resolveConflict = false) => {
    if (!authUser || !canReachPos() || activeSessionRef.current !== authUser) return;
    if (pushInFlightRef.current && !resolveConflict) return;
    if (!resolveConflict && authUser.role === 'owner' && syncBaseRef.current && JSON.stringify(syncCurrentRef.current) !== JSON.stringify(syncBaseRef.current)) {
      void handleSyncWithServer();
      return;
    }
    const sequence = ++pullSequenceRef.current;
    const isCurrent = () => !signal?.aborted && activeSessionRef.current === authUser && sequence === pullSequenceRef.current;
    try {
      if (!isLocalDevice && authUser?.role === 'owner' && !legacyHistoryImportedRef.current) {
        legacyHistoryImportedRef.current = true;
        if (movements.length || debts.length || supplierDebts.length) {
          await fetch('/api/v1/sync/import-legacy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ movements, debts, supplierDebts })
          });
        }
      }
      if (!isCurrent()) return;
      const revision = serverRevisionRef.current;
      const syncUrl = revision ? `/api/v1/sync?since=${encodeURIComponent(revision)}` : '/api/v1/sync';
      const res = await fetch(syncUrl, { cache: 'no-store', signal });
      if (!isCurrent()) return;
      if (res.status === 304) return;
      if (res.status === 401) {
        setAuthUser(null);
        setActiveTab('chiqim');
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (isCurrent() && data.success && data.state) {
          applyingServerStateRef.current = true;
          const remote = browserSnapshot(data.state);
          const dirty = authUser.role === 'owner' && syncBaseRef.current && JSON.stringify(syncCurrentRef.current) !== JSON.stringify(syncBaseRef.current);
          const s = dirty ? mergeBrowserSnapshot(syncBaseRef.current, browserSnapshot(syncCurrentRef.current), remote) : data.state;
          syncBaseRef.current = remote;
          syncCurrentRef.current = browserSnapshot(s);
          serverRevisionRef.current = data.serverTimestamp || s.lastUpdated || null;
          if (typeof data.apiKey === 'string') setApiKey(data.apiKey);
          const serverProducts = Array.isArray(s.products) ? removeDemoProducts(s.products) : [];
          setProducts(serverProducts);
          if (s.storeInfo) setStoreInfo(s.storeInfo);
          if (Array.isArray(s.categories)) setCategories(s.categories);
          if (Array.isArray(s.movements)) setMovements(s.movements);
          if (Array.isArray(s.debts)) {
            setDebts(s.debts);
          }
          if (Array.isArray(s.supplierDebts)) {
            setSupplierDebts(s.supplierDebts);
          }
          if (Array.isArray(s.customers)) {
            setCustomers(s.customers);
          }
          window.setTimeout(() => {
            if (activeSessionRef.current !== authUser) return;
            applyingServerStateRef.current = false;
            serverSyncReadyRef.current = true;
            if (dirty) void handleSyncWithServer();
          }, 0);
        }
      }
    } catch (err) {
      // Offline or network blip
    }
  };

  useEffect(() => {
    serverRevisionRef.current = null;
    syncBaseRef.current = null;
    serverSyncReadyRef.current = false;
    applyingServerStateRef.current = false;
    legacyHistoryImportedRef.current = false;
    setApiKey('');
    if (!authUser) return;

    const controller = new AbortController();
    const refresh = () => { void fetchLatestStateFromServer(controller.signal); };
    const refreshVisible = () => { if (!document.hidden) refresh(); };
    refresh();
    const interval = setInterval(refreshVisible, 15_000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('online', refresh);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('online', refresh);
    };
  }, [authUser]);

  // Server REST API bilan ikki tomonlama sinxronizatsiya (Push changes to server)
  async function handleSyncWithServer(overrideProducts?: Product[]) {
    if (authUser?.role !== 'owner' || !canReachPos() || activeSessionRef.current !== authUser || !serverRevisionRef.current) return;
    if (pushInFlightRef.current) return;
    const snapshot = browserSnapshot({ ...syncCurrentRef.current, ...(overrideProducts ? { products: overrideProducts } : {}) });
    if (JSON.stringify(snapshot) === JSON.stringify(syncBaseRef.current)) return;
    pushInFlightRef.current = true;
    ++pullSequenceRef.current;
    setIsSyncingWithServer(true);
    try {
      const res = await fetch('/api/v1/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...snapshot,
          baseRevision: serverRevisionRef.current,
          clientTimestamp: new Date().toISOString()
        })
      });
      if (activeSessionRef.current !== authUser) return;
      if (res.status === 409) {
        await fetchLatestStateFromServer(undefined, true);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        syncBaseRef.current = snapshot;
        serverRevisionRef.current = data.serverTimestamp || data.state?.lastUpdated || serverRevisionRef.current;
        if (data.success && data.apiKey) {
          setApiKey(data.apiKey);
        }
      }
    } catch (err) {
      console.warn('[Sync] Server bilan ulanish kutilmoqda:', err);
    } finally {
      pushInFlightRef.current = false;
      setIsSyncingWithServer(false);
      if (activeSessionRef.current === authUser && canReachPos() && JSON.stringify(syncCurrentRef.current) !== JSON.stringify(syncBaseRef.current)) {
        window.setTimeout(() => { void handleSyncWithServer(); }, 1000);
      }
    }
  }

  // Har safar foydalanuvchi tovar qo'shganda yoki o'zgartirganda darhol serverga yuborish (Debounce 500ms)
  useEffect(() => {
    if (!serverSyncReadyRef.current || applyingServerStateRef.current) return;
    const timer = setTimeout(() => {
      handleSyncWithServer();
    }, 500);
    return () => clearTimeout(timer);
  }, [products, categories, movements, debts, supplierDebts, storeInfo]);

  // Today's Key Metrics for Header
  const { todayRevenue, todayProfit } = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    // Yuqoridagi "Bugungi tushum" so'mda; dollarli telefon savdosi unga qo'shilmaydi.
    const todayChiqim = movements.filter(
      (m) => m.type === 'chiqim' && currencyOf(m) === 'UZS' && m.timestamp.slice(0, 10) === todayStr
    );
    const todayVazvrat = movements.filter(
      (m) => m.type === 'vazvrat' && currencyOf(m) === 'UZS' && m.timestamp.slice(0, 10) === todayStr
    );

    const grossRevenue = todayChiqim.reduce((sum, m) => sum + m.totalRevenue, 0);
    const vazvratRevenue = todayVazvrat.reduce((sum, m) => sum + m.totalRevenue, 0);
    const revenue = Math.max(0, grossRevenue - vazvratRevenue);

    const grossProfit = todayChiqim.reduce((sum, m) => sum + m.profit, 0);
    const vazvratProfit = todayVazvrat.reduce((sum, m) => sum + m.profit, 0);
    const profit = grossProfit - vazvratProfit;

    return { todayRevenue: revenue, todayProfit: profit };
  }, [movements]);

  const activeDebtsCount = debts.filter((d) => d.status !== 'yopildi').length;
  const activeSupplierDebtsCount = supplierDebts.filter((d) => d.status !== 'yopildi').length;
  const outOfStockCount = useMemo(() => products.filter((p) => p.stock <= 0).length, [products]);

  // Online Orders metric
  const unprintedOrdersCount = useMemo(() => {
    return onlineOrders.filter((o) => !o.isPrinted).length;
  }, [onlineOrders]);

  // Fetch & Refresh Online Orders from Server
  const handleRefreshOnlineOrders = async () => {
    try {
      const res = await fetch('/api/v1/telegram/miniapp/orders');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.orders)) {
          setOnlineOrders((current) => mergeOnlineOrders(current, data.orders));
        }
      }
    } catch (e) {
      console.warn('Refresh online orders error:', e);
    }
  };

  // Print Order Receipt & mark printed
  const handlePrintOrderReceipt = (order: OnlineOrder) => {
    const receiptData: SaleReceiptData = {
      receiptNumber: order.receiptNumber || order.orderNumber,
      date: order.createdAt,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerAddress: order.customerAddress,
      paymentMethod: order.paymentMethod,
      items: order.items.map((it) => ({
        id: it.productId,
        name: it.productName,
        category: it.category,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        total: it.totalPrice
      })),
      subtotal: order.subtotal || order.totalAmount,
      discount: 0,
      total: order.totalAmount,
      paidAmount: order.soldAt || order.receiptNumber ? order.totalAmount : 0,
      cashierName: `Telegram Mini App (${order.customerName})`,
      notes: `${order.soldAt || order.receiptNumber ? '' : 'ZAKAZ (hali sotilmagan) | '}Online Zakaz #${order.orderNumber} | Tel: ${order.customerPhone} | Manzil: ${order.customerAddress || 'Olib ketish'}`
    };

    setAutoPrintActiveReceipt(true);
    setActiveReceiptToPrint(receiptData);

    fetch(`/api/v1/telegram/miniapp/orders/${order.id}/mark-printed`, {
      method: 'POST'
    }).catch((err) => console.warn(err));

    setOnlineOrders((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, isPrinted: true, status: 'chiqarildi' } : o
      )
    );
  };

  // Zakazni Kassaga o'tkazish: tovarlar savatga yuklanadi, sotilganda ombordan chiqadi.
  const handleSellOnlineOrder = (order: OnlineOrder) => {
    setPresetOrder({
      id: order.id,
      orderNumber: order.orderNumber,
      items: order.items.map((it) => ({ productId: it.productId, productName: it.productName, quantity: it.quantity, unitPrice: it.unitPrice })),
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerAddress: order.customerAddress || (order.deliveryType === 'yetkazib_berish' ? 'Yetkazib berish' : "Do'kondan olib ketildi (Paxtaobod)"),
      nonce: Date.now()
    });
    setActiveTab('chiqim');
  };

  const handleOnlineOrderSold = async (orderId: string, receiptNumber: string) => {
    setOnlineOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'bajarildi', receiptNumber, soldAt: new Date().toISOString() } : o)));
    try {
      await fetch(`/api/v1/telegram/miniapp/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'bajarildi', receiptNumber })
      });
    } catch (e) {
      console.warn('Zakaz holati saqlanmadi:', e);
    }
  };

  // Update order status (e.g. yangi -> chiqarildi -> yetkazilmoqda -> bajarildi)
  const handleUpdateOrderStatus = async (orderId: string, newStatus: OnlineOrderStatus) => {
    try {
      const res = await fetch(`/api/v1/telegram/miniapp/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      if (res.ok) {
        setOnlineOrders((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: newStatus } : o))
        );
      } else {
        const body = await res.json().catch(() => ({}));
        alert(body.error || "Zakaz holati o'zgartirilmadi.");
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Automated background polling for incoming Telegram Mini App orders
  useEffect(() => {
    if (authUser?.role !== 'owner') return;
    let isSubscribed = true;

    const pollPendingOrders = async () => {
      if (document.hidden || !canReachPos()) return;
      try {
        const res = await fetch('/api/v1/telegram/miniapp/pending-orders');
        if (!res.ok) return;
        const data = await res.json();
        if (!isSubscribed || !Array.isArray(data.orders)) return;

        const pendingList: OnlineOrder[] = data.orders;

        if (pendingList.length > 0) {
          // 1. Play cash register chime sound
          if (audioAlertOnlineOrders) {
            playCashRegisterChime();
          }

          // 2. Trigger receipt modal with autoPrint
          if (autoPrintOnlineOrders) {
            const newest = pendingList[0];
            const receiptData: SaleReceiptData = {
              receiptNumber: newest.receiptNumber || newest.orderNumber,
              date: newest.createdAt,
              customerName: newest.customerName,
              customerPhone: newest.customerPhone,
              customerAddress: newest.customerAddress,
              paymentMethod: newest.paymentMethod,
              items: newest.items.map((it) => ({
                id: it.productId,
                name: it.productName,
                category: it.category,
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                total: it.totalPrice
              })),
              subtotal: newest.subtotal || newest.totalAmount,
              discount: 0,
              total: newest.totalAmount,
              paidAmount: 0,
              cashierName: `Telegram Mini App (${newest.customerName})`,
              notes: `ZAKAZ (hali sotilmagan) | Online Zakaz #${newest.orderNumber} | Tel: ${newest.customerPhone} | Manzil: ${newest.customerAddress || 'Olib ketish'}`
            };

            setAutoPrintActiveReceipt(true);
            setActiveReceiptToPrint(receiptData);

            // Mark as printed on server
            fetch(`/api/v1/telegram/miniapp/orders/${newest.id}/mark-printed`, {
              method: 'POST'
            }).catch((err) => console.warn('Failed to mark order printed:', err));
          }

          // 3. Refresh orders & products list so POS inventory and movements are immediately updated
          handleRefreshOnlineOrders();
          void fetchLatestStateFromServer();
        }
      } catch (e) {
        // Network blip, will retry next cycle
      }
    };

    // Initial check
    pollPendingOrders();

    // Online orders do not need sub-second polling; a calmer interval avoids
    // rate-limit spikes when several phones share the same shop internet.
    const interval = setInterval(pollPendingOrders, 15_000);
    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [authUser?.id, authUser?.role, autoPrintOnlineOrders, audioAlertOnlineOrders]);

  // Handle Kirim (Incoming stock)
  const handleConfirmKirim = (
    items: {
      product: Product;
      quantity: number;
      unitCost: number;
      currency?: Currency;
      wholesalePrice?: number;
      unitPrice: number;
    }[],
    supplier: string,
    notes: string,
    supplierDebtInfo?: {
      isDebt: boolean;
      paidAmount: number;
      remainingAmount: number;
      supplierPhone?: string;
      dueDate?: string;
    }
  ) => {
    const nowISO = new Date().toISOString();
    const newMovements: StockMovement[] = [];

    // Tovar valyutasi birinchi kirimda belgilanadi: boshqa valyutada kirim qabul qilinmaydi.
    const currencyMismatch = items.find((item) => {
      const existing = products.find((p) => p.id === item.product.id);
      return existing && currencyOf(existing) !== currencyOf({ currency: item.currency });
    });
    if (currencyMismatch) {
      window.alert(`"${currencyMismatch.product.name}" boshqa valyutadagi tovar. Valyuta o'zgarmaydi: yangi tovar yarating.`);
      return;
    }

    setProducts((prevProducts) => {
      let updated = [...prevProducts];

      items.forEach((item) => {
        const prodIndex = updated.findIndex((p) => p.id === item.product.id);
        if (prodIndex !== -1) {
          const current = updated[prodIndex];
          updated[prodIndex] = {
            ...current,
            name: item.product.name.trim(),
            category: item.product.category.trim(),
            stock: current.stock + item.quantity,
            purchasePrice: item.unitCost,
            wholesalePrice: item.wholesalePrice !== undefined
              ? item.wholesalePrice
              : current.wholesalePrice || Math.round(item.unitPrice * 0.8),
            sellingPrice: item.unitPrice
          };
        } else {
          updated.push({
            ...item.product,
            stock: item.quantity,
            purchasePrice: item.unitCost,
            wholesalePrice: item.wholesalePrice !== undefined
              ? item.wholesalePrice
              : item.product.wholesalePrice || Math.round(item.unitPrice * 0.8),
            sellingPrice: item.unitPrice
          });
        }
      });

      return updated;
    });

    items.forEach((item) => {
      newMovements.push({
        id: `mov-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        type: 'kirim',
        productId: item.product.id,
        productName: item.product.name,
        category: item.product.category,
        quantity: item.quantity,
        unitCost: item.unitCost,
        unitPrice: item.unitPrice,
        ...(item.currency === 'USD' ? { currency: 'USD' as const } : {}),
        totalCost: roundMoney(item.unitCost * item.quantity, currencyOf({ currency: item.currency })),
        totalRevenue: roundMoney(item.unitCost * item.quantity, currencyOf({ currency: item.currency })),
        profit: 0,
        timestamp: nowISO,
        counterparty: supplier,
        notes: supplierDebtInfo?.isDebt
          ? `${notes ? notes + ' | ' : ''}Qarzga olindi (Qoldiq: ${formatMoney(supplierDebtInfo.remainingAmount, currencyOf({ currency: item.currency }))})`
          : notes
      });
    });
    setMovements((prev) => [...newMovements, ...prev]);

    // Automatically record into Supplier Debts if purchased on credit / partial credit
    if (supplierDebtInfo && supplierDebtInfo.isDebt && supplierDebtInfo.remainingAmount > 0) {
      const prodSummary = items.map((i) => `${i.product.name} (${i.quantity} ta)`).join(', ');
      const batchCurrency = currencyOf({ currency: items[0]?.currency });
      const totalBatchCost = roundMoney(items.reduce((s, i) => s + i.quantity * i.unitCost, 0), batchCurrency);

      const newSuppDebt: SupplierDebtRecord = {
        id: `supp-debt-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        supplierName: supplier.trim() || 'Ulgurji Ta\'minotchi',
        supplierPhone: supplierDebtInfo.supplierPhone,
        productSummary: prodSummary,
        ...(batchCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        totalDebt: totalBatchCost,
        paidAmount: supplierDebtInfo.paidAmount,
        remainingAmount: supplierDebtInfo.remainingAmount,
        dueDate: supplierDebtInfo.dueDate,
        createdAt: nowISO,
        status: supplierDebtInfo.paidAmount > 0 ? 'qisman_tolandi' : 'faol',
        notes: notes ? `${notes} (Tovar kirimi orqali olindi)` : 'Tovar kirimi orqali partiya olindi',
        paymentHistory: supplierDebtInfo.paidAmount > 0 ? [
          {
            id: `spay-${Date.now()}`,
            date: nowISO,
            amount: supplierDebtInfo.paidAmount,
            method: 'naqd',
            notes: 'Tovar qabulida berilgan avans'
          }
        ] : []
      };

      setSupplierDebts((prev) => [newSuppDebt, ...prev]);
    }
  };

  // Print receipt helper for any movement
  const handlePrintMovementReceipt = (m: StockMovement) => {
    const relatedMovements = m.batchSaleId
      ? movements.filter((mov) => mov.batchSaleId === m.batchSaleId)
      : [m];

    const totalRev = relatedMovements.reduce((sum, item) => sum + item.totalRevenue, 0);
    const isReturn = m.type === 'vazvrat' || m.isReturn === true;

    const receipt: SaleReceiptData = {
      receiptNumber: m.receiptNumber || (isReturn ? `VZV-${m.id.slice(-6)}` : `PB-${m.id.slice(-6)}`),
      date: m.timestamp,
      customerName: m.counterparty || (isReturn ? 'Mijoz (Vazvrat)' : 'Do\'kon mijozi'),
      customerPhone: m.customerPhone,
      customerAddress: m.customerAddress || 'Do\'kondan (Paxtaobod)',
      currency: currencyOf(m),
      paymentMethod: m.paymentMethod || 'naqd',
      items: relatedMovements.map((item) => ({
        id: item.productId,
        name: item.productName,
        category: item.category,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.totalRevenue
      })),
      subtotal: totalRev + relatedMovements.reduce((sum, row) => sum + (row.discountAmount || 0), 0),
      total: totalRev,
      notes: m.notes,
      cashierName: 'Sayfullo (Hisobchi)',
      isReturn: isReturn,
      returnReason: m.returnReason,
      ...(!isReturn && m.type === 'chiqim' ? movementPaymentSummary(m, relatedMovements, debts) : {}),
      ...(m.paymentMethod === 'aralash' ? { paymentParts: {
        naqd: relatedMovements.reduce((sum, row) => sum + (row.paymentParts?.naqd || 0), 0),
        click_payme: relatedMovements.reduce((sum, row) => sum + (row.paymentParts?.click_payme || 0), 0)
      } } : {})
    };

    setActiveReceiptToPrint(receipt);
  };

  // Server-authoritative sale: the cart is cleared only after the VPS confirms
  // the transaction. This prevents intermittent network errors from losing a sale.
  const handleConfirmChiqimServer = async (
    items: { product: Product; quantity: number; unitPrice: number }[],
    paymentMethod: PaymentMethod,
    customerName: string,
    customerPhone: string,
    customerAddress: string,
    notes: string,
    debtDetails?: { paidNow: number; discountAmount?: number; receiptNumber?: string; cashPart?: number }
  ): Promise<void> => {
    if (!canReachPos()) throw new Error('Internet uzilgan. Savat shu oynada saqlanadi. Aloqa tiklangach qayta urinib ko‘ring.');
    const requestBody = JSON.stringify({
        items: items.map(item => ({ productId: item.product.id, quantity: item.quantity, unitPrice: item.unitPrice })),
        paymentMethod,
        customerName,
        customerPhone,
        customerAddress,
        notes,
        discount: debtDetails?.discountAmount,
        paidNow: debtDetails?.paidNow,
        cashPart: debtDetails?.cashPart,
        receiptNumber: debtDetails?.receiptNumber
    });
    const sendSale = () => fetch('/api/v1/sales', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody
    });
    let response: Response;
    try {
      response = await sendSale();
      if ([429, 502, 503, 504].includes(response.status)) {
        await new Promise(resolve => window.setTimeout(resolve, 700));
        response = await sendSale();
      }
    } catch {
      // The same receipt number makes this retry safe even if the first request
      // reached the VPS but its response was lost on a weak connection.
      await new Promise(resolve => window.setTimeout(resolve, 700));
      response = await sendSale();
    }
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) {
      setAuthUser(null);
      setActiveTab('chiqim');
      throw new Error('Sessiya tugagan. PIN bilan qayta kiring; savat saqlanib turibdi.');
    }
    if (!response.ok) throw new Error(body.error || 'Savdo VPS serveriga saqlanmadi. Qayta urinib ko‘ring.');
    await fetchLatestStateFromServer();
  };

  // Legacy local sale builder is kept for old offline data migration only.
  const handleConfirmChiqim = (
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
    }
  ) => {
    const nowISO = new Date().toISOString();
    const newMovements: StockMovement[] = [];
    // Bitta chekda bitta valyuta: tovarlarning valyutasi bir xil bo'lishi shart.
    const saleCurrency = currencyOf(items[0]?.product);
    if (items.some((item) => currencyOf(item.product) !== saleCurrency)) {
      window.alert("Bitta chekda faqat bitta valyuta bo'lishi mumkin. So'mli va dollarli tovarlarni alohida savdo qiling.");
      return;
    }
    const subtotal = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0), saleCurrency);
    const accounting = saleAccounting(items.map(item => item.quantity * item.unitPrice), debtDetails?.paidNow ?? (paymentMethod === 'nasiya' ? 0 : subtotal), debtDetails?.discountAmount, saleCurrency);
    const saleTotalRevenue = accounting.total;
    const previousCustomerDebt = customerNetBalance(debts, customerName, customerPhone, saleCurrency);
    const batchId = `batch-${Date.now()}`;
    const receiptNum = debtDetails?.receiptNumber || `PB-${nowISO.slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 900)}`;

    if (authUser?.role === 'worker') {
      fetch('/api/v1/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map(item => ({ productId: item.product.id, quantity: item.quantity, unitPrice: item.unitPrice })),
          paymentMethod,
          customerName,
          customerPhone,
          customerAddress,
          notes,
            discount: debtDetails?.discountAmount
        })
      }).then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Savdo saqlanmadi.');
        await fetchLatestStateFromServer();
      }).catch(error => {
        window.alert(error instanceof Error ? error.message : 'Savdo serverga saqlanmadi.');
      });
    }

    setProducts((prevProducts) => {
      return prevProducts.map((p) => {
        const soldItem = items.find((i) => i.product.id === p.id);
        if (soldItem) {
          return {
            ...p,
            stock: Math.max(0, p.stock - soldItem.quantity)
          };
        }
        return p;
      });
    });

    items.forEach((item, index) => {
      const line = accounting.lines[index];
      const totalRev = line.revenue;
      const totalCost = roundMoney(item.quantity * item.product.purchasePrice, saleCurrency);
      const profit = roundMoney(totalRev - totalCost, saleCurrency);

      newMovements.push({
        id: `mov-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        type: 'chiqim',
        ...(saleCurrency === 'USD' ? { currency: 'USD' as const } : {}),
        productId: item.product.id,
        productName: item.product.name,
        category: item.product.category,
        quantity: item.quantity,
        unitCost: item.product.purchasePrice,
        unitPrice: item.unitPrice,
        totalCost,
        totalRevenue: totalRev,
        discountAmount: line.discount,
        paidAmount: line.paid,
        debtRemaining: line.debt,
        previousCustomerDebt,
        customerTotalDebt: roundMoney(previousCustomerDebt + accounting.remaining, saleCurrency),
        profit,
        timestamp: nowISO,
        paymentMethod,
        counterparty: customerName,
        customerPhone,
        customerAddress,
        receiptNumber: receiptNum,
        batchSaleId: batchId,
        notes
      });
    });

    setMovements((prev) => [...newMovements, ...prev]);

    // Automatically remember and update Customer Profile
    if (customerName && customerName.trim() !== "Do'kon mijozi") {
      const cleanName = customerName.trim();
      setCustomers((prevCustomers) => {
        const existingIndex = prevCustomers.findIndex(
          (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase()
        );

        if (existingIndex !== -1) {
          const updated = [...prevCustomers];
          updated[existingIndex] = {
            ...updated[existingIndex],
            phone: customerPhone && customerPhone.trim() !== '+998' ? customerPhone : updated[existingIndex].phone,
            address: customerAddress || updated[existingIndex].address,
            lastVisit: nowISO
          };
          return updated;
        } else {
          const newCust: CustomerProfile = {
            id: `cust-${Date.now()}`,
            name: cleanName,
            phone: customerPhone && customerPhone.trim() !== '+998' ? customerPhone : '+998 ',
            address: customerAddress || 'Paxtaobod',
            notes: `Oxirgi xarid: ${items.map((i) => i.product.name).join(', ')}`,
            createdAt: nowISO,
            lastVisit: nowISO
          };
          return [newCust, ...prevCustomers];
        }
      });
    }

    // If Nasiya (Debt) or partial payment left as debt
    if (accounting.remaining > 0 && debtDetails) {
      const remaining = accounting.remaining;
      if (remaining > 0) {
        const newDebt: DebtRecord = {
          id: `debt-${Date.now()}`,
          movementId: newMovements[0]?.id,
          customerName,
          customerPhone: customerPhone || '+998',
          ...(saleCurrency === 'USD' ? { currency: 'USD' as const } : {}),
          totalDebt: saleTotalRevenue,
          paidAmount: accounting.paid,
          remainingAmount: remaining,
          dueDate: '',
          createdAt: nowISO,
          status: accounting.paid > 0 ? 'qisman_tolandi' : 'faol',
          notes: items.map((i) => `${i.product.name} (${i.quantity} ta)`).join(', '),
          paymentHistory: accounting.paid > 0 ? [
            {
              date: nowISO,
              amount: accounting.paid,
              method: 'naqd'
            }
          ] : []
        };

        // Mijozning oldingi ortiqcha to'lovi (haqqi) yangi nasiyadan ayriladi.
        setDebts((prev) => [applyCustomerCredit(prev, newDebt, nowISO), ...prev]);
      }
    }
  };

  // Open Vazvrat Modal (Optionally pre-filled with an existing movement / sale)
  const handleOpenVazvratModal = (movement?: StockMovement) => {
    setVazvratInitialMovement(movement);
    setIsWorkerReturnOpen(true);
  };

  // Confirm Vazvrat (Returned Goods)
  const handleConfirmVazvrat = (data: {
    productId: string;
    productName: string;
    category: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    totalRefund: number;
    paymentMethod: PaymentMethod;
    customerName: string;
    customerPhone: string;
    returnReason: string;
    notes: string;
    restoreStock: boolean;
    printReceipt: boolean;
    originalMovementId?: string;
    originalReceiptNumber?: string;
  }) => {
    const nowISO = new Date().toISOString();
    const batchId = `vazvrat-batch-${Date.now()}`;
    const receiptNum = `VZV-${Date.now().toString().slice(-6)}`;

    // 1. If restoreStock is true, increase product stock in products state
    if (data.restoreStock) {
      setProducts((prevProducts) => {
        return prevProducts.map((p) => {
          if (p.id === data.productId) {
            return {
              ...p,
              stock: p.stock + data.quantity
            };
          }
          return p;
        });
      });
    }

    // 2. Create StockMovement entry with type: 'vazvrat'
    const returnCurrency = currencyOf(products.find((p) => p.id === data.productId) ?? { category: data.category });
    const totalCost = roundMoney(data.unitCost * data.quantity, returnCurrency);
    const profit = roundMoney(data.totalRefund - totalCost, returnCurrency);

    const newMovement: StockMovement = {
      id: `vazvrat-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      productId: data.productId,
      productName: data.productName,
      category: data.category,
      type: 'vazvrat',
      // Smena (kassa yopish) qaytarishni shu xodimning kassasidan ayirishi uchun.
      employeeId: authUser?.id,
      employeeName: authUser?.name,
      ...(returnCurrency === 'USD' ? { currency: 'USD' as const } : {}),
      quantity: data.quantity,
      unitCost: data.unitCost,
      unitPrice: data.unitPrice,
      totalCost: totalCost,
      totalRevenue: data.totalRefund,
      profit: profit,
      counterparty: data.customerName.trim() || 'Mijoz (Vazvrat)',
      customerPhone: data.customerPhone.trim() || undefined,
      customerAddress: 'Do\'kondan qaytarildi (Paxtaobod)',
      paymentMethod: data.paymentMethod,
      timestamp: nowISO,
      notes: data.notes ? `${data.notes} (Sabab: ${data.returnReason})` : `Vazvrat sababi: ${data.returnReason}`,
      receiptNumber: receiptNum,
      batchSaleId: batchId,
      isReturn: true,
      returnReason: data.returnReason,
      originalMovementId: data.originalMovementId,
    };

    setMovements((prev) => [newMovement, ...prev]);

    // 3. If refundMethod is 'nasiya', adjust customer debt
    if (data.paymentMethod === 'nasiya') {
      const totalRefundSum = data.totalRefund;
      setDebts((prevDebts) => {
        let remainingRefundToDeduct = totalRefundSum;
        const sameIds = new Set(sameCustomerDebts(prevDebts, data.customerName, data.customerPhone).map((d) => d.id));
        return prevDebts.map((debt) => {
          if (remainingRefundToDeduct <= 0) return debt;
          const isSameCustomer = sameIds.has(debt.id);

          // Faqat shu valyutadagi nasiya kamayadi (dollarli qaytarish so'mli qarzga tegmaydi).
          if (isSameCustomer && currencyOf(debt) === returnCurrency && debt.status !== 'yopildi' && debt.remainingAmount > 0) {
            const deduction = Math.min(debt.remainingAmount, remainingRefundToDeduct);
            remainingRefundToDeduct = roundMoney(remainingRefundToDeduct - deduction, returnCurrency);
            const newRemaining = roundMoney(debt.remainingAmount - deduction, returnCurrency);
            const newPaid = roundMoney(debt.paidAmount + deduction, returnCurrency);
            return {
              ...debt,
              paidAmount: newPaid,
              remainingAmount: newRemaining,
              status: newRemaining <= 0 ? 'yopildi' : 'qisman_tolandi',
              notes: `${debt.notes ? debt.notes + ' | ' : ''}Vazvrat hisobiga ${formatMoney(deduction, returnCurrency)} kamaytirildi`,
              paymentHistory: [
                ...(debt.paymentHistory || []),
                {
                  date: nowISO,
                  amount: deduction,
                  // Qarzdan ayirish naqd pul emas: kassaga kirim bo'lib hisoblanmasligi kerak.
                  method: 'vazvrat' as const,
                  employeeId: authUser?.id,
                  employeeName: authUser?.name
                }
              ]
            };
          }
          return debt;
        });
      });
    }

    // 4. Open Return Receipt if requested
    if (data.printReceipt) {
      const returnReceipt: SaleReceiptData = {
        receiptNumber: receiptNum,
        currency: returnCurrency,
        date: nowISO,
        customerName: data.customerName.trim() || 'Mijoz',
        customerPhone: data.customerPhone.trim() || undefined,
        customerAddress: 'Paxtaobod Beeline',
        paymentMethod: data.paymentMethod,
        items: [
          {
            id: data.productId,
            name: data.productName,
            category: data.category,
            quantity: data.quantity,
            unitPrice: data.unitPrice,
            total: data.totalRefund
          }
        ],
        subtotal: data.totalRefund,
        total: data.totalRefund,
        notes: `Vazvrat: ${data.returnReason}${data.notes ? ` | ${data.notes}` : ''}`,
        cashierName: 'Sayfullo (Hisobchi)',
        isReturn: true,
        returnReason: data.returnReason
      };

      setActiveReceiptToPrint(returnReceipt);
    }
  };

  // Add new product directly
  const handleAddNewProductDirect = (newProd: Product) => {
    setProducts((prev) => [newProd, ...prev]);
  };

  // Update product in warehouse
  // Tahrirlash oynasi ochiq turganda boshqa qurilmada savdo yoki kirim bo'lishi
  // mumkin. Oynadagi eski nusxa yangi ma'lumot ustiga yozilmasligi uchun faqat
  // foydalanuvchi o'zgartirgan maydonlar olinadi; qoldiqqa esa faqat farq
  // (yangi - oyna ochilgandagi) qo'shiladi.
  const handleUpdateProduct = (updated: Product, opened?: Product) => {
    setProducts((prev) => prev.map((p) => {
      if (p.id !== updated.id) return p;
      if (!opened) return updated;
      const next: Product = { ...p };
      for (const key of Object.keys(updated) as (keyof Product)[]) {
        if (key === 'stock') continue;
        if (JSON.stringify(updated[key]) !== JSON.stringify(opened[key])) (next as any)[key] = updated[key];
      }
      next.stock = Math.max(0, p.stock + (updated.stock - opened.stock));
      return next;
    }));
  };

  // Delete product
  const handleDeleteProduct = (productId: string) => {
    setProducts((prev) => prev.filter((p) => p.id !== productId));
  };

  // Clear products with zero stock
  const handleClearZeroStockProducts = () => {
    setProducts((prev) => prev.filter((p) => p.stock > 0));
  };

  // Quick Kirim for a product from stock table
  const handleQuickKirimForProduct = (product: Product) => {
    const qty = prompt(`"${product.name}" uchun qabul qilingan miqdorni kiriting (dona):`, '10');
    if (!qty || isNaN(Number(qty)) || Number(qty) <= 0) return;

    handleConfirmKirim(
      [
        {
          product,
          quantity: Number(qty),
          unitCost: product.purchasePrice,
          unitPrice: product.sellingPrice
        }
      ],
      'Baza / Tezkor Kirim',
      'Omborxona jadvalidan tezkor kirim qilindi'
    );
  };

  // Bulk Excel / CSV Import handler
  const handleExecuteExcelImport = (
    items: {
      product: Product;
      isNew: boolean;
      addedStock: number;
      baseStock?: number;
    }[],
    createKirimRecord: boolean,
    supplierName: string,
    notes: string
  ) => {
    try {
      const nowISO = new Date().toISOString();
      const newMovements: StockMovement[] = [];
      const batchId = `excel-batch-${Date.now()}`;
      const safeSupplier = String(supplierName || 'Ommaviy Kirim (Excel)').trim();
      const safeNotes = String(notes || 'Excel / CSV orqali ommaviy yuklandi').trim();

      // 1. Update Products list
      setProducts((prevProducts) => {
        const updated = [...prevProducts];

        items.forEach((item, index) => {
          if (!item || !item.product) return;
          const cleanProduct: Product = {
            id: item.product.id || `prod-${Date.now()}-${index}-${Math.random().toString(36).substr(2, 4)}`,
            name: String(item.product.name || 'Nomsiz tovar').trim(),
            category: String(item.product.category || 'Aksessuarlar').trim(),
            brand: String(item.product.brand || 'Universal').trim(),
            barcode: String(item.product.barcode || `${Math.floor(100000 + Math.random() * 900000)}`).trim(),
            purchasePrice: Math.max(0, Number(item.product.purchasePrice) || 0),
            sellingPrice: Math.max(0, Number(item.product.sellingPrice) || 0),
            wholesalePrice: Math.max(0, Number(item.product.wholesalePrice) || Math.round((Number(item.product.sellingPrice) || 0) * 0.85)),
            stock: Math.max(0, Number(item.product.stock) || 0),
            minStockAlert: Math.max(1, Number(item.product.minStockAlert) || 5)
          };

          const idx = updated.findIndex((p) => p.id === cleanProduct.id);
          if (idx !== -1) {
            // Fayl tanlangandan keyin sotilgan tovarlar qoldig'i qayta tiklanmasligi
            // uchun mavjud tovarga faqat import qilinayotgan farq qo'shiladi.
            const baseStock = typeof item.baseStock === 'number' ? item.baseStock : updated[idx].stock;
            updated[idx] = { ...cleanProduct, stock: Math.max(0, updated[idx].stock + (cleanProduct.stock - baseStock)) };
          } else {
            updated.unshift(cleanProduct);
          }

          // 2. Prepare Kirim StockMovement if requested and addedStock > 0
          const addedQty = Number(item.addedStock) || 0;
          if (createKirimRecord && addedQty > 0) {
            const cost = cleanProduct.purchasePrice;
            const price = cleanProduct.sellingPrice;
            newMovements.push({
              id: `mov-${Date.now()}-${index}-${Math.random().toString(36).substr(2, 5)}`,
              type: 'kirim',
              productId: cleanProduct.id,
              productName: cleanProduct.name,
              category: cleanProduct.category,
              quantity: addedQty,
              unitCost: cost,
              unitPrice: price,
              totalCost: cost * addedQty,
              totalRevenue: cost * addedQty,
              profit: 0,
              timestamp: nowISO,
              counterparty: safeSupplier,
              batchSaleId: batchId,
              notes: safeNotes ? `${safeNotes} (Excel ommaviy kirim)` : 'Excel / CSV orqali ommaviy yuklandi'
            });
          }
        });

        return updated;
      });

      // 3. Add to movements if kirim records were created
      if (newMovements.length > 0) {
        setMovements((prev) => [...newMovements, ...prev]);
      }

      // 4. Also register any new categories from the imported products
      const importedCategories = items
        .map((i) => i.product?.category?.trim())
        .filter((c): c is string => Boolean(c));
      if (importedCategories.length > 0) {
        setCategories((prevCats) => {
          const set = new Set([...prevCats, ...importedCategories]);
          return Array.from(set);
        });
      }
    } catch (err) {
      console.error('Failed to execute excel import:', err);
    }
  };

  // Debt payment handling
  // Xodimning nasiya amallari to'g'ridan-to'g'ri serverga yoziladi (xodim to'liq sinxron qila olmaydi).
  const postWorkerDebtAction = async (url: string, body: unknown, fallbackError: string): Promise<boolean> => {
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) throw new Error(data.error || fallbackError);
      await fetchLatestStateFromServer(undefined, true);
      return true;
    } catch (error) {
      window.alert(error instanceof Error ? error.message : fallbackError);
      return false;
    }
  };

  const handleAddDebtPayment = (
    debtId: string,
    amount: number,
    method: 'naqd' | 'click_payme'
  ) => {
    if (authUser?.role === 'worker') {
      void postWorkerDebtAction(`/api/v1/debts/${encodeURIComponent(debtId)}/pay`, { amount, method }, "To'lov serverga saqlanmadi.");
      return;
    }
    const nowIso = new Date().toISOString();
    const actor = authUser ? { id: authUser.id, name: authUser.name } : undefined;
    setDebts((prev) => prev.map((d) => (d.id === debtId ? applyDebtPayment(d, amount, method, nowIso, actor).debt : d)));
  };

  /** Mijozning umumiy to'lovi: eng eski nasiyadan boshlab yopiladi. */
  const handleAddCustomerPayment = async (
    customer: { name: string; phone?: string; currency: 'UZS' | 'USD' },
    amount: number,
    method: 'naqd' | 'click_payme'
  ): Promise<boolean> => {
    if (authUser?.role === 'worker') {
      return postWorkerDebtAction('/api/v1/debts/customer-pay', { ...customer, amount, method }, "To'lov serverga saqlanmadi.");
    }
    const plan = planCustomerPayment(debts, customer.name, customer.phone, customer.currency, amount);
    if (plan.applied <= 0) return false;
    const nowIso = new Date().toISOString();
    const actor = authUser ? { id: authUser.id, name: authUser.name } : undefined;
    const creditId = `debt-${Date.now()}-avans`;
    // Reja eng so'nggi holatdan tuziladi: aralash to'lovda naqd va Click qismlari ketma-ket yoziladi,
    // ikkinchisi birinchisi yopgan nasiyalarni qayta tanlab qolmasligi kerak.
    setDebts((prev) => {
      const fresh = planCustomerPayment(prev, customer.name, customer.phone, customer.currency, amount);
      const parts = new Map(fresh.allocations.map((a) => [a.debtId, a.amount]));
      const paid = prev.map((d) => (parts.has(d.id) ? applyDebtPayment(d, parts.get(d.id)!, method, nowIso, actor).debt : d));
      if (fresh.leftover <= 0 || !fresh.allocations.length || paid.some((d) => d.id === creditId)) return paid;
      // Qarzdan ortiq berilgan pul mijoz haqqi bo'lib qoladi va keyingi nasiyasidan ayriladi.
      const ref = prev.find((d) => d.id === fresh.allocations[0].debtId)!;
      return [makeCustomerCredit({ id: creditId, customerName: ref.customerName, customerPhone: ref.customerPhone, currency: customer.currency, amount: fresh.leftover, method, nowIso, actor }), ...paid];
    });
    return true;
  };

  const handleAddNewDebtManual = (newDebt: DebtRecord) => {
    if (authUser?.role === 'worker') {
      const first = newDebt.paymentHistory?.[0];
      void postWorkerDebtAction('/api/v1/debts', {
        customerName: newDebt.customerName,
        customerPhone: newDebt.customerPhone,
        totalDebt: newDebt.totalDebt,
        paidAmount: newDebt.paidAmount,
        dueDate: newDebt.dueDate,
        notes: newDebt.notes,
        currency: newDebt.currency,
        initialMethod: first?.method === 'click_payme' ? 'click_payme' : 'naqd'
      }, 'Nasiya serverga saqlanmadi.');
      return;
    }
    setDebts((prev) => [applyCustomerCredit(prev, newDebt, newDebt.createdAt), ...prev]);
    // Yangi mijoz keyingi safar "doimiy mijozlar" ro'yxatida chiqishi uchun bazaga eslab qolinadi.
    if (newDebt.customerPhone.replace(/\D/g, '').length >= 9) {
      void fetch('/api/v1/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newDebt.customerName, phone: newDebt.customerPhone })
      }).then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (response.ok && data?.data?.id) {
          setCustomers((prev) => (prev.some((c) => c.id === data.data.id) ? prev.map((c) => (c.id === data.data.id ? data.data : c)) : [data.data, ...prev]));
        }
      }).catch(() => undefined);
    }
  };

  /** Rahbar: mijoz va uning barcha nasiyalarini serverda butunlay o'chirish, so'ng holatni qayta yuklash. */
  const handlePurgeCustomer = async (customer: { name: string; phone?: string }): Promise<boolean> => {
    try {
      const response = await fetch('/api/v1/customers/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: customer.name, phone: customer.phone, confirm: "O'CHIRISH" })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) throw new Error(data.error || "O'chirilmadi.");
      // Mahalliy nusxadan server o'chirgan yozuvlarni darhol olib tashlaymiz, so'ng server holati bilan tenglashtiramiz.
      const removed = new Set<string>(data.debtIds || []);
      setDebts((prev) => prev.filter((d) => !removed.has(d.id)));
      setCustomers((prev) => prev.filter((c) => !(data.customerIds || []).includes(c.id)));
      await fetchLatestStateFromServer(undefined, true);
      window.alert(`${customer.name} o'chirildi: ${data.debtsRemoved} ta nasiya yozuvi.`);
      return true;
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "O'chirilmadi.");
      return false;
    }
  };

  /** Rahbar: nasiyani tahrirlash yoki bekor qilish (to'liq sinxron orqali saqlanadi). */
  const handleUpdateDebt = (updated: DebtRecord) => {
    setDebts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
  };

  // Supplier Debts Handlers
  const handleAddSupplierDebtPayment = (
    debtId: string,
    amount: number,
    method: 'naqd' | 'karta' | 'hisob_raqam',
    notes?: string
  ) => {
    const nowISO = new Date().toISOString();
    setSupplierDebts((prev) =>
      prev.map((d) => {
        if (d.id === debtId) {
          const newPaid = d.paidAmount + amount;
          const newRemaining = Math.max(0, d.totalDebt - newPaid);
          const history = d.paymentHistory || [];
          return {
            ...d,
            paidAmount: newPaid,
            remainingAmount: newRemaining,
            status: newRemaining === 0 ? 'yopildi' : 'qisman_tolandi',
            paymentHistory: [
              ...history,
              {
                id: `spay-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                date: nowISO,
                amount,
                method,
                notes
              }
            ]
          };
        }
        return d;
      })
    );
  };

  const handleAddNewSupplierDebt = (
    newDebtData: Omit<SupplierDebtRecord, 'id' | 'createdAt' | 'status' | 'paymentHistory'>
  ) => {
    const nowISO = new Date().toISOString();
    const remaining = Math.max(0, newDebtData.totalDebt - (newDebtData.paidAmount || 0));
    const newRecord: SupplierDebtRecord = {
      ...newDebtData,
      id: `supp-debt-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      createdAt: nowISO,
      remainingAmount: remaining,
      status: remaining === 0 ? 'yopildi' : (newDebtData.paidAmount > 0 ? 'qisman_tolandi' : 'faol'),
      paymentHistory: newDebtData.paidAmount > 0 ? [
        {
          id: `spay-${Date.now()}`,
          date: nowISO,
          amount: newDebtData.paidAmount,
          method: 'naqd',
          notes: 'Dastlabki to\'lov'
        }
      ] : []
    };

    setSupplierDebts((prev) => [newRecord, ...prev]);
  };

  const handleUpdateSupplierDebt = (updatedDebt: SupplierDebtRecord) => {
    setSupplierDebts((prev) =>
      prev.map((d) => (d.id === updatedDebt.id ? updatedDebt : d))
    );
  };

  const handleDeleteSupplierDebt = (debtId: string) => {
    if (confirm("Ushbu ta'minotchi qarz yozuvini o'chirmoqchimisiz?")) {
      setSupplierDebts((prev) => prev.filter((d) => d.id !== debtId));
    }
  };

  // Store settings update
  const handleUpdateStoreInfo = (newInfo: StoreSettings) => {
    setStoreInfo(newInfo);
  };

  // Bulk update prices across inventory
  const handleBatchUpdatePrices = (
    category: string,
    percentChange: number,
    target: 'sellingPrice' | 'wholesalePrice'
  ) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (category !== 'all' && p.category !== category) return p;
        const currentVal = p[target] || p.sellingPrice;
        const newVal = Math.max(0, Math.round((currentVal * (1 + percentChange / 100)) / 500) * 500);
        return {
          ...p,
          [target]: newVal
        };
      })
    );
  };

  // Single product price update from table
  const handleUpdateSingleProductPrices = (
    productId: string,
    costPrice: number,
    wholesalePrice: number,
    sellingPrice: number
  ) => {
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? {
              ...p,
              costPrice,
              wholesalePrice,
              sellingPrice
            }
          : p
      )
    );
  };

  // Category Management Handlers
  const handleAddCategory = (newCat: string): boolean => {
    const trimmed = newCat.trim();
    if (!trimmed) return false;
    if (categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      return false;
    }
    setCategories((prev) => [...prev, trimmed]);
    return true;
  };

  const handleEditCategory = (oldCat: string, newCat: string): boolean => {
    const trimmed = newCat.trim();
    if (!trimmed) return false;
    if (
      trimmed.toLowerCase() !== oldCat.toLowerCase() &&
      categories.some((c) => c.toLowerCase() === trimmed.toLowerCase())
    ) {
      return false;
    }

    setCategories((prev) => prev.map((c) => (c === oldCat ? trimmed : c)));
    // Also update all products assigned to oldCat
    setProducts((prev) =>
      prev.map((p) => (p.category === oldCat ? { ...p, category: trimmed } : p))
    );
    // Also update all movement logs
    setMovements((prev) =>
      prev.map((m) => (m.category === oldCat ? { ...m, category: trimmed } : m))
    );
    return true;
  };

  const handleDeleteCategory = (catToDelete: string): boolean => {
    setCategories((prev) => prev.filter((c) => c !== catToDelete));
    // Reassign products to standard fallback if needed
    setProducts((prev) =>
      prev.map((p) =>
        p.category === catToDelete ? { ...p, category: 'Aksessuarlar' } : p
      )
    );
    return true;
  };

  const handleRequireAdminPin = (targetTab?: AccountingTab) => {
    setPendingTab(targetTab || null);
    window.alert("Rahbar bo'limiga kirish uchun kassir hisobidan chiqing va Rahbar foydalanuvchisini tanlang.");
  };

  const handleAdminUnlockSuccess = () => {
    if (pendingTab) {
      setActiveTab(pendingTab);
      setPendingTab(null);
    }
  };

  const handleAdminLock = async () => {
    if (canReachPos()) {
      await fetch('/api/v1/auth/logout', { method: 'POST', signal: AbortSignal.timeout(4000) }).catch(() => undefined);
    }
    setAuthUser(null);
    const protectedTabs: AccountingTab[] = ['report', 'supplier-debts', 'hisobchi'];
    if (protectedTabs.includes(activeTab)) {
      setActiveTab('chiqim');
    }
  };

  // Check if opened as standalone Telegram Mini App (e.g. from Telegram Web App button)
  const isMiniAppRoute = typeof window !== 'undefined' && (
    new URLSearchParams(window.location.search).get('view') === 'miniapp' ||
    window.location.pathname === '/miniapp'
  );

  if (isMiniAppRoute) {
    return (
      <TelegramMiniAppView
        products={products}
        isStandalone={true}
        onOrderPlaced={() => {
          handleRefreshOnlineOrders();
        }}
      />
    );
  }

  if (isAuthLoading) {
    return <div className="min-h-screen bg-stone-950 text-stone-300 flex items-center justify-center text-sm font-bold">CRM yuklanmoqda…</div>;
  }

  if (!authUser) {
    return <LoginScreen onLogin={(user) => {
      setAuthUser(user);
      setActiveTab(user.role === 'owner' ? 'report' : 'chiqim');
    }} />;
  }

  if (authUser.role === 'technician') {
    return <TechnicianServiceView user={authUser} onLogout={handleAdminLock} />;
  }

  return (
    <Suspense fallback={<div className="fixed inset-x-0 top-0 z-[120] h-1 bg-amber-400 animate-pulse" aria-label="Yuklanmoqda" />}>
    <div className="min-h-screen bg-stone-100 text-stone-900 font-sans flex flex-col lg:flex-row">

      {!isOnline && (
        <div role="status" className="fixed inset-x-0 top-0 z-[110] bg-amber-100 px-3 py-2 text-center text-xs font-semibold text-amber-950">
          Internet uzilgan. Yuklangan katalog va savatdan foydalanish mumkin. Savdoni aloqa tiklangach tasdiqlang.
        </div>
      )}
      {/* Left Column Sidebar (Chap tarafdagi vertikal ustun) */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDebtsCount={activeDebtsCount}
        activeSupplierDebtsCount={activeSupplierDebtsCount}
        outOfStockCount={outOfStockCount}
        unprintedOrdersCount={unprintedOrdersCount}
        storeInfo={storeInfo}
        isAdminUnlocked={isAdminUnlocked}
        onLockAdmin={handleAdminLock}
        onOpenVazvrat={() => handleOpenVazvratModal()}
        onOpenExcelImport={() => setIsExcelImportModalOpen(true)}
        onOpenPdfReports={handleOpenPdfReports}
        onOpenInstallModal={() => setIsInstallModalOpen(true)}
        onOpenPhotoKirim={() => setIsPhotoKirimModalOpen(true)}
        onOpenApiModal={() => setIsApiModalOpen(true)}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        collapsed={sidebarCollapsed}
        onCollapse={() => setSidebarCollapsedPersist(true)}
      />
      {isMobileMenuOpen && (
        <button
          type="button"
          aria-label="Menyuni yopish"
          onClick={() => setIsMobileMenuOpen(false)}
          className="no-print lg:hidden fixed inset-0 z-40 bg-stone-950/55 backdrop-blur-[1px]"
        />
      )}
      {sidebarCollapsed && (
        <button
          type="button"
          onClick={() => setSidebarCollapsedPersist(false)}
          title="Menyuni ochish"
          className="no-print hidden lg:flex fixed top-3 left-3 z-50 w-10 h-10 items-center justify-center rounded-xl bg-stone-950 text-white shadow-lg hover:bg-stone-800"
        >
          <span className="text-xl leading-none">☰</span>
        </button>
      )}

      {/* Right Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 ${sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-64'}`}>
        {/* Sleek Top Bar */}
        <TopNavbar
          activeTab={activeTab}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          todayRevenue={todayRevenue}
          outOfStockCount={outOfStockCount}
          isAdminUnlocked={isAdminUnlocked}
          onLockAdmin={handleAdminLock}
          onOpenPdfReports={handleOpenPdfReports}
          onOpenPhotoKirim={() => setIsPhotoKirimModalOpen(true)}
        />

        {/* Main Container */}
        <main className={`flex-1 w-full mx-auto px-2.5 sm:px-6 pt-3 sm:pt-6 pb-28 lg:pb-12 overflow-x-clip ${activeTab === 'chiqim' ? 'max-w-[1700px]' : 'max-w-7xl'}`}>
        {isLocalDevice && <OfflineDevicePanel local />}
        {activeTab === 'report' && (
          !isAdminUnlocked ? (
            <div className="py-16 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-400/20 text-amber-600 border border-amber-400/40 flex items-center justify-center mx-auto shadow-xs">
                <Lock className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-black text-stone-900">Kunlik Foyda va Hisobot Himoyalangan</h3>
                <p className="text-xs text-stone-500 mt-1">
                  Ushbu bo'lim faqat do'kon rahbari uchun mo'ljallangan. Sof foyda, sof tushum va to'liq hisobotlarni ko'rish uchun 4 xonali PIN-kodni kiriting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRequireAdminPin('report')}
                className="w-full py-3 bg-amber-400 hover:bg-amber-300 text-stone-950 font-black rounded-xl text-sm shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>PIN-kodni kiritish</span>
              </button>
            </div>
          ) : (
            <ReportsDashboard debts={debts} movements={movements} onOpenPdfReports={handleOpenPdfReports} />
          )
        )}

        {activeTab === 'chiqim' && (
          <>
            <ChiqimFormView
              presetCustomer={presetCustomer}
              presetOrder={presetOrder}
              onOrderSold={handleOnlineOrderSold}
              topSlot={
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 lg:gap-3 items-start">
            <CashExpensePanel
              user={authUser}
              movements={movements}
              debts={debts}
            />
            <CashShiftPanel user={authUser} />
            </div>
              }
              products={products}
              recentChiqimMovements={movements.filter((m) => m.type === 'chiqim')}
              historyMovements={movements}
              customers={customers}
              debts={debts}
              onConfirmChiqim={handleConfirmChiqimServer}
              onPrintReceipt={handlePrintMovementReceipt}
              onQuickPayPastDebt={handleAddDebtPayment}
            />

          </>
        )}

        {activeTab === 'customers' && (
          <CustomersPanel
            isOwner={authUser?.role === 'owner'}
            localCustomers={authUser?.role === 'owner' ? customers : []}
            onPick={(customer) => {
              setPresetCustomer({ name: customer.name, phone: customer.phone, address: customer.address, nonce: Date.now() });
              setActiveTab('chiqim');
            }}
            onChanged={() => { void fetchLatestStateFromServer(undefined, true); }}
          />
        )}

        {activeTab === 'journal' && (
          <MovementJournalView
            movements={movements}
            isAdminUnlocked={isAdminUnlocked}
            onRequireUnlock={() => handleRequireAdminPin()}
            onPrintReceipt={handlePrintMovementReceipt}
            onOpenVazvrat={(movement) => handleOpenVazvratModal(movement)}
          />
        )}

        {activeTab === 'stock' && (
          <StockBalanceView
            products={products}
            categories={categories}
            isAdminUnlocked={isAdminUnlocked}
            onRequireUnlock={() => handleRequireAdminPin()}
            onAddProduct={handleAddNewProductDirect}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onQuickKirimForProduct={handleQuickKirimForProduct}
            onClearZeroStockProducts={handleClearZeroStockProducts}
            onAddCategory={handleAddCategory}
            onEditCategory={handleEditCategory}
            onDeleteCategory={handleDeleteCategory}
            onOpenPromo={isAdminUnlocked ? () => setIsPromoOpen(true) : undefined}
            onOpenExcelImport={() => setIsExcelImportModalOpen(true)}
            onOpenPdfReports={handleOpenPdfReports}
            onNavigateToAiAnalyst={() => setActiveTab('ai-analyst')}
          />
        )}

        {activeTab === 'debts' && !isAdminUnlocked && (
          <WorkerDebtPanel onChanged={fetchLatestStateFromServer} storeInfo={storeInfo} />
        )}

        {activeTab === 'debts' && isAdminUnlocked && (
          <DebtsView
            debts={debts}
            movements={movements}
            storeInfo={storeInfo}
            onAddDebtPayment={handleAddDebtPayment}
            onAddNewDebt={handleAddNewDebtManual}
            onAddCustomerPayment={handleAddCustomerPayment}
            onUpdateDebt={isAdminUnlocked ? handleUpdateDebt : undefined}
            onPurgeCustomer={isAdminUnlocked ? handlePurgeCustomer : undefined}
            onOpenPayments={() => setActiveTab('debt-payments')}
            currentUserName={authUser?.name}
            customers={customers}
          />
        )}

        {activeTab === 'inventory' && isAdminUnlocked && (
          <InventoryView products={products} categories={categories} onApplied={() => fetchLatestStateFromServer(undefined, true)} />
        )}

        {activeTab === 'debt-payments' && isAdminUnlocked && (
          <DebtPaymentsView debts={debts} movements={movements} storeName={(storeInfo ?? STORE_INFO).name} />
        )}

        {activeTab === 'supplier-debts' && (
          !isAdminUnlocked ? (
            <div className="py-16 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/20 text-amber-700 border border-amber-500/40 flex items-center justify-center mx-auto shadow-xs">
                <Lock className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-black text-stone-900">Ta'minotchi Qarzlari Himoyalangan</h3>
                <p className="text-xs text-stone-500 mt-1">
                  Ta'minotchilarga bo'lgan qarzlar va to'lovlar jurnali faqat do'kon rahbari uchun ochiq.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRequireAdminPin('supplier-debts')}
                className="w-full py-3 bg-stone-900 hover:bg-stone-800 text-amber-400 font-black rounded-xl text-sm shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>PIN-kodni kiritish</span>
              </button>
            </div>
          ) : (
            <SupplierDebtsView
              supplierDebts={supplierDebts}
              onAddSupplierDebtPayment={handleAddSupplierDebtPayment}
              onAddNewSupplierDebt={handleAddNewSupplierDebt}
              onUpdateSupplierDebt={handleUpdateSupplierDebt}
              onDeleteSupplierDebt={handleDeleteSupplierDebt}
              onNavigateToKirim={() => setActiveTab('kirim')}
            />
          )
        )}

        {activeTab === 'hisobchi' && (
          !isAdminUnlocked ? (
            <div className="py-16 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-400/20 text-amber-600 border border-amber-400/40 flex items-center justify-center mx-auto shadow-xs">
                <Lock className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-black text-stone-900">Hisobchi va Tizim Sozlamalari Himoyalangan</h3>
                <p className="text-xs text-stone-500 mt-1">
                  Ushbu bo'lim faqat do'kon rahbari uchun mo'ljallangan. Buxgalteriya va narxlarni boshqarish uchun PIN-kodni kiriting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRequireAdminPin('hisobchi')}
                className="w-full py-3 bg-amber-400 hover:bg-amber-300 text-stone-950 font-black rounded-xl text-sm shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>PIN-kodni kiritish</span>
              </button>
            </div>
          ) : (
            <>
              {!isLocalDevice && <OfflineDevicePanel local={false} />}
              {!isLocalDevice && <TelegramBackupPanel />}
              <WorkerManagement />
              <HisobchiPanelView
                products={products}
                movements={movements}
                debts={debts}
                supplierDebts={supplierDebts}
                storeInfo={storeInfo}
                onUpdateStoreInfo={handleUpdateStoreInfo}
                onBatchUpdatePrices={handleBatchUpdatePrices}
                onUpdateSingleProductPrices={handleUpdateSingleProductPrices}
              />
            </>
          )
        )}

        {activeTab === 'ai-analyst' && (
          !isAdminUnlocked ? (
            <div className="py-16 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-400/20 text-amber-600 border border-amber-400/40 flex items-center justify-center mx-auto shadow-xs">
                <Sparkles className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-black text-stone-900">AI Tahlilchi & Xarid Maslahatchisi Himoyalangan</h3>
                <p className="text-xs text-stone-500 mt-1">
                  Savdo tahlillari, xatolar diagnostikasi, zakaz tavsiyalari va Telegram bot sozlamalari do'kon rahbari uchun himoyalangan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRequireAdminPin('ai-analyst')}
                className="w-full py-3 bg-amber-400 hover:bg-amber-300 text-stone-950 font-black rounded-xl text-sm shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>PIN-kodni kiritish</span>
              </button>
            </div>
          ) : (
            <AiAnalystView
              products={products}
              movements={movements}
              debts={debts}
              storeInfo={storeInfo}
              apiKey={apiKey}
            />
          )
        )}

        {activeTab === 'telegram-orders' && (
          <TelegramOrdersManagementView
            orders={onlineOrders}
            products={products}
            storeInfo={storeInfo}
            autoPrintEnabled={autoPrintOnlineOrders}
            onToggleAutoPrint={(enabled) => {
              setAutoPrintOnlineOrders(enabled);
              try { localStorage.setItem('pb_beeline_autoprint', String(enabled)); } catch { /* ignore */ }
            }}
            audioAlertEnabled={audioAlertOnlineOrders}
            onToggleAudioAlert={(enabled) => {
              setAudioAlertOnlineOrders(enabled);
              try { localStorage.setItem('pb_beeline_audioalert', String(enabled)); } catch { /* ignore */ }
            }}
            onPrintOrderReceipt={handlePrintOrderReceipt}
            onSellOrder={handleSellOnlineOrder}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onRefreshOrders={handleRefreshOnlineOrders}
          />
        )}
      </main>

      {activeTab === 'kirim' && (
        <KirimFormView
          onClose={() => setActiveTab('stock')}
          products={products}
          categories={categories}
          recentKirimMovements={movements.filter((m) => m.type === 'kirim')}
          supplierNames={Array.from(new Set([
            ...supplierDebts.map((debt) => debt.supplierName),
            ...movements.filter((m) => m.type === 'kirim' && !m.isReturn).map((m) => m.counterparty)
          ].flatMap((name) => name?.trim() ? [name.trim()] : []))).sort((a, b) => a.localeCompare(b))}
          onConfirmKirim={handleConfirmKirim}
          onSubmitWorkerKirim={isWorkerUser ? async (payload) => {
            const response = await fetch('/api/v1/worker/kirim', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Kirim saqlanmadi.');
            await fetchLatestStateFromServer();
          } : undefined}
          onAddNewProductDirect={isWorkerUser ? undefined : handleAddNewProductDirect}
          onAddCategory={isWorkerUser ? undefined : (handleAddCategory)}
          onEditCategory={isWorkerUser ? undefined : (handleEditCategory)}
          onDeleteCategory={isWorkerUser ? undefined : (handleDeleteCategory)}
          onNavigateToSupplierDebts={isWorkerUser ? undefined : (() => setActiveTab('supplier-debts'))}
          onOpenExcelImport={isWorkerUser ? undefined : (() => setIsExcelImportModalOpen(true))}
          onOpenPhotoKirim={isWorkerUser ? undefined : (() => setIsPhotoKirimModalOpen(true))}
        />
      )}

      {/* Global Printable Receipt Modal */}
      {activeReceiptToPrint && (
        <PrintReceiptModal
          receipt={activeReceiptToPrint}
          storeInfo={storeInfo}
          autoPrint={autoPrintActiveReceipt}
          onClose={() => {
            setActiveReceiptToPrint(null);
            setAutoPrintActiveReceipt(false);
          }}
        />
      )}

      {/* Desktop App Install & Instructions Modal */}
      <PWAInstallModal
        isOpen={isInstallModalOpen}
        onClose={() => setIsInstallModalOpen(false)}
      />

      {/* Ishchi uchun serverga yoziladigan tovar qaytarish */}
      <WorkerReturnModal
        isOpen={isWorkerReturnOpen}
        products={products}
        prefillMovement={vazvratInitialMovement}
        isOwner={authUser?.role === 'owner'}
        onClose={() => { setIsWorkerReturnOpen(false); setVazvratInitialMovement(undefined); }}
        cashierName={authUser?.name || 'Kassir'}
        onDone={(receipt) => {
          fetchLatestStateFromServer();
          if (receipt) setActiveReceiptToPrint(receipt);
        }}
      />

      {/* Vazvrat Modal (Mijozdan tovar qaytarish) */}
      <VazvratModal
        isOpen={false}
        onClose={() => {
          setIsVazvratModalOpen(false);
          setVazvratInitialMovement(undefined);
        }}
        products={products}
        debts={debts}
        prefillMovement={vazvratInitialMovement}
        customers={customers}
        onConfirmVazvrat={handleConfirmVazvrat}
      />

      {/* Excel / CSV Bulk Import Modal (1 kunda barcha tovarlarni kiritish) */}
      <ExcelImportModal
        isOpen={isExcelImportModalOpen}
        onClose={() => setIsExcelImportModalOpen(false)}
        existingProducts={products}
        categories={categories}
        onConfirmImport={handleExecuteExcelImport}
        onImportSuccess={handleExecuteExcelImport}
      />

      {/* AI Foto Kirim Modal (Kamera + Gemini OCR) */}
      <PhotoKirimModal
        isOpen={isPhotoKirimModalOpen}
        onClose={() => setIsPhotoKirimModalOpen(false)}
        existingProducts={products}
        categories={categories}
        onConfirmKirim={handleConfirmKirim}
      />

      {/* Rasmiy Rangli PDF Hisobotlar Modali (Zakaz, Savdo, Ombor, Nasiyalar) */}
      <PdfReportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        initialReportType={pdfReportType}
        products={products}
        movements={movements}
        debts={debts}
        supplierDebts={supplierDebts}
        storeInfo={storeInfo}
        isAdminUnlocked={isAdminUnlocked}
      />

      {/* REST API & 1C / Telegram Bot Integratsiya Modali */}
      <ApiIntegrationModal
        isOpen={isApiModalOpen}
        onClose={() => setIsApiModalOpen(false)}
        apiKey={apiKey}
        onSyncNow={handleSyncWithServer}
        isSyncing={isSyncingWithServer}
      />

      {/* Ishchi uchun telefon pastki menyusi: faqat Kassa, Nasiya, Qaytarish, Chiqish */}
      {isWorkerUser && (
        <div className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-stone-950/95 backdrop-blur-md border-t border-stone-800 px-2 py-1 shadow-2xl safe-area-bottom">
          <div className="flex items-center justify-around">
            {([
              { label: 'Kassa', Icon: ShoppingBag, active: activeTab === 'chiqim', onClick: () => setActiveTab('chiqim') },
              { label: 'Mijozlar', Icon: Users, active: activeTab === 'customers', onClick: () => setActiveTab('customers') },
              { label: 'Nasiya', Icon: BookOpen, active: activeTab === 'debts', onClick: () => setActiveTab('debts') },
              { label: 'Qaytarish', Icon: RotateCcw, active: false, onClick: () => handleOpenVazvratModal() },
              { label: 'Chiqish', Icon: LogOut, active: false, onClick: () => handleAdminLock() }
            ]).map(item => (
              <button key={item.label} type="button" onClick={() => { setIsMobileMenuOpen(false); item.onClick(); }}
                className={`min-w-0 flex-1 py-1.5 flex flex-col items-center gap-0.5 text-[9px] font-black ${item.active ? 'text-amber-400' : 'text-stone-400'}`}>
                <item.Icon className="w-5 h-5" />
                <span className="truncate w-full">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Mobile Sticky Bottom Navigation Bar (Telefonda Asosiy Qulay Boshqaruv) */}
      {!isWorkerUser && (
      <div className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-stone-950/95 backdrop-blur-md border-t border-stone-800 px-2 py-1 shadow-2xl safe-area-bottom">
        <div className="flex items-center justify-around">
          {/* 1. Kassa (Sotuv) */}
          <button
            onClick={() => {
              setActiveTab('chiqim');
              setIsMobileMenuOpen(false);
            }}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all cursor-pointer ${
              activeTab === 'chiqim' && !isMobileMenuOpen
                ? 'text-amber-400 font-black'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <div className={`p-1 rounded-lg ${activeTab === 'chiqim' && !isMobileMenuOpen ? 'bg-amber-400/20' : ''}`}>
              <ShoppingBag className="w-5 h-5 stroke-[2.2]" />
            </div>
            <span className="text-[10px] mt-0.5 tracking-tight">Kassa</span>
          </button>

          {/* 2. Kirim */}
          <button
            onClick={() => {
              setActiveTab('kirim');
              setIsMobileMenuOpen(false);
            }}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all cursor-pointer ${
              activeTab === 'kirim' && !isMobileMenuOpen
                ? 'text-emerald-400 font-black'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <div className={`p-1 rounded-lg ${activeTab === 'kirim' && !isMobileMenuOpen ? 'bg-emerald-400/20' : ''}`}>
              <ArrowDownLeft className="w-5 h-5 stroke-[2.2]" />
            </div>
            <span className="text-[10px] mt-0.5 tracking-tight">Kirim</span>
          </button>

          {/* 3. AI Foto Kirim (Telefon kamerasini bir bosishda ochish) */}
          <button
            type="button"
            onClick={() => {
              setIsPhotoKirimModalOpen(true);
              setIsMobileMenuOpen(false);
            }}
            className="flex flex-col items-center justify-center -mt-4 py-1 px-2.5 rounded-2xl bg-gradient-to-tr from-amber-400 to-amber-500 text-stone-950 shadow-lg active:scale-95 transition-all cursor-pointer border-2 border-stone-900"
            title="AI Foto Kirim (Kamera orqali tovar qabul qilish)"
          >
            <div className="p-1.5 rounded-xl bg-stone-950 text-amber-400 shadow-inner">
              <Camera className="w-5 h-5 stroke-[2.5]" />
            </div>
            <span className="text-[9px] font-black mt-0.5 tracking-tight uppercase">Foto</span>
          </button>

          {/* 4. Nasiya */}
          <button
            onClick={() => {
              setActiveTab('debts');
              setIsMobileMenuOpen(false);
            }}
            className={`relative flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all cursor-pointer ${
              activeTab === 'debts' && !isMobileMenuOpen
                ? 'text-amber-400 font-black'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <div className={`p-1 rounded-lg ${activeTab === 'debts' && !isMobileMenuOpen ? 'bg-amber-400/20' : ''}`}>
              <BookOpen className="w-5 h-5 stroke-[2.2]" />
            </div>
            <span className="text-[10px] mt-0.5 tracking-tight">Nasiya</span>
            {activeDebtsCount > 0 && (
              <span className="absolute top-1 right-2 px-1 py-0.2 bg-amber-400 text-stone-950 font-black text-[9px] rounded-full leading-none">
                {activeDebtsCount}
              </span>
            )}
          </button>

          {/* 5. Barcha qolgan bo'limlar yon menyuda */}
          <button
            onClick={() => setIsMobileMenuOpen(true)}
            className={`relative flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all cursor-pointer ${
              isMobileMenuOpen || !['chiqim', 'kirim', 'debts'].includes(activeTab)
                ? 'text-amber-400 font-black'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <div className={`p-1 rounded-lg ${isMobileMenuOpen ? 'bg-amber-400/20' : ''}`}>
              <SlidersHorizontal className="w-5 h-5 stroke-[2.2]" />
            </div>
            <span className="text-[10px] mt-0.5 tracking-tight">Menyu</span>
            {!isAdminUnlocked && (
              <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-amber-400"></span>
            )}
          </button>
        </div>
      </div>
      )}

      {/* Mobile Management Sheet (Boshqaruv va Rahbar Menyu): faqat Rahbar */}
      {false && isMobileMenuOpen && !isWorkerUser && (
        <div className="no-print lg:hidden fixed inset-0 z-50 bg-stone-950/70 backdrop-blur-xs flex flex-col justify-end transition-opacity">
          <div 
            className="flex-1"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          <div className="bg-stone-900 text-white rounded-t-3xl border-t border-stone-800 p-5 shadow-2xl max-h-[85vh] overflow-y-auto space-y-4">
            {/* Sheet Header */}
            <div className="flex items-center justify-between border-b border-stone-800 pb-3">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                  <span>Boshqaruv & Rahbar Bo'limi</span>
                </h3>
                <p className="text-xs text-stone-400 mt-0.5">
                  Foyda, hisobotlar va qo'shimcha amallar
                </p>
              </div>
              <button
                onClick={() => setIsMobileMenuOpen(false)}
                className="p-1.5 rounded-full bg-stone-800 text-stone-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Admin Status Pill */}
            <div className="bg-stone-950 p-3 rounded-2xl border border-stone-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold ${isAdminUnlocked ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-400/20 text-amber-400'}`}>
                  {isAdminUnlocked ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                </div>
                <div>
                  <div className="text-xs font-black text-white">
                    {isAdminUnlocked ? '🔓 Rahbar Rejimi Ochiq' : '🔒 Kassir Rejimi'}
                  </div>
                  <div className="text-[10px] text-stone-400">
                    {isAdminUnlocked ? 'Foyda va tan narxlar ko\'rinmoqda' : 'Foyda va qarzlar yashiringan'}
                  </div>
                </div>
              </div>

              {isAdminUnlocked ? (
                <button
                  onClick={() => {
                    handleAdminLock();
                    setIsMobileMenuOpen(false);
                  }}
                  className="px-2.5 py-1 bg-red-600/30 hover:bg-red-600/50 text-red-200 border border-red-500/40 text-xs font-bold rounded-xl flex items-center gap-1 cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                  <span>Qulflash</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    handleRequireAdminPin();
                  }}
                  className="px-2.5 py-1 bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-black rounded-xl flex items-center gap-1 cursor-pointer shadow-xs"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>PIN kiritish</span>
                </button>
              )}
            </div>

            {/* Management Menu Grid */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {/* Kunlik Foyda */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (!isAdminUnlocked) {
                    handleRequireAdminPin('report');
                  } else {
                    setActiveTab('report');
                  }
                }}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  activeTab === 'report'
                    ? 'bg-amber-400 text-stone-950 border-amber-400'
                    : 'bg-stone-950 hover:bg-stone-800 text-stone-200 border-stone-800'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <BarChart3 className="w-5 h-5 text-amber-400" />
                  {!isAdminUnlocked && <Lock className="w-3.5 h-3.5 text-stone-500" />}
                </div>
                <div className="mt-2">
                  <div className="text-xs font-black">Kunlik Foyda</div>
                  <div className="text-[10px] text-stone-400 mt-0.5">Sof daromad & tushum</div>
                </div>
              </button>

              {/* Inventarizatsiya */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (!isAdminUnlocked) handleRequireAdminPin('inventory');
                  else setActiveTab('inventory');
                }}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  activeTab === 'inventory'
                    ? 'bg-amber-400 text-stone-950 border-amber-400'
                    : 'bg-stone-950 hover:bg-stone-800 text-stone-200 border-stone-800'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <ClipboardCheck className="w-5 h-5 text-amber-400" />
                  {!isAdminUnlocked && <Lock className="w-3.5 h-3.5 text-stone-500" />}
                </div>
                <div className="mt-2">
                  <div className="text-xs font-black">Inventarizatsiya</div>
                  <div className="text-[10px] text-stone-400 mt-0.5">Tovar sanash va solishtirish</div>
                </div>
              </button>

              {/* Nasiya to'lovlari (kunlik) */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (!isAdminUnlocked) handleRequireAdminPin('debt-payments');
                  else setActiveTab('debt-payments');
                }}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  activeTab === 'debt-payments'
                    ? 'bg-emerald-500 text-white border-emerald-500'
                    : 'bg-stone-950 hover:bg-stone-800 text-stone-200 border-stone-800'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <Wallet className="w-5 h-5 text-emerald-400" />
                  {!isAdminUnlocked && <Lock className="w-3.5 h-3.5 text-stone-500" />}
                </div>
                <div className="mt-2">
                  <div className="text-xs font-black">Nasiya to'lovlari</div>
                  <div className="text-[10px] text-stone-400 mt-0.5">Kunlik: oldingi va keyingi qarz</div>
                </div>
              </button>

              {/* Ta'minotchi Qarzlari */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (!isAdminUnlocked) {
                    handleRequireAdminPin('supplier-debts');
                  } else {
                    setActiveTab('supplier-debts');
                  }
                }}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  activeTab === 'supplier-debts'
                    ? 'bg-red-500 text-white border-red-500'
                    : 'bg-stone-950 hover:bg-stone-800 text-stone-200 border-stone-800'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <Truck className="w-5 h-5 text-red-400" />
                  {activeSupplierDebtsCount > 0 ? (
                    <span className="px-1.5 py-0.2 bg-red-600 text-white text-[9px] font-black rounded-full">
                      {activeSupplierDebtsCount}
                    </span>
                  ) : !isAdminUnlocked ? (
                    <Lock className="w-3.5 h-3.5 text-stone-500" />
                  ) : null}
                </div>
                <div className="mt-2">
                  <div className="text-xs font-black">Ta'minotchi Qarzi</div>
                  <div className="text-[10px] text-stone-400 mt-0.5">Dilerlarga qarzlar</div>
                </div>
              </button>

              {/* Kirim-Chiqim Jurnali */}
              <button
                onClick={() => {
                  setActiveTab('journal');
                  setIsMobileMenuOpen(false);
                }}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  activeTab === 'journal'
                    ? 'bg-amber-400 text-stone-950 border-amber-400'
                    : 'bg-stone-950 hover:bg-stone-800 text-stone-200 border-stone-800'
                }`}
              >
                <FileText className="w-5 h-5 text-amber-400" />
                <div className="mt-2">
                  <div className="text-xs font-black">Harakatlar Jurnali</div>
                  <div className="text-[10px] text-stone-400 mt-0.5">Barcha savdo va cheklar</div>
                </div>
              </button>

              {/* Hisobchi Paneli */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (!isAdminUnlocked) {
                    handleRequireAdminPin('hisobchi');
                  } else {
                    setActiveTab('hisobchi');
                  }
                }}
                className={`p-3.5 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                  activeTab === 'hisobchi'
                    ? 'bg-amber-400 text-stone-950 border-amber-400'
                    : 'bg-stone-950 hover:bg-stone-800 text-stone-200 border-stone-800'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <Calculator className="w-5 h-5 text-amber-400" />
                  {!isAdminUnlocked && <Lock className="w-3.5 h-3.5 text-stone-500" />}
                </div>
                <div className="mt-2">
                  <div className="text-xs font-black">Hisobchi Paneli</div>
                  <div className="text-[10px] text-stone-400 mt-0.5">Rekvizit & hisob-kitob</div>
                </div>
              </button>

              {/* AI Tahlilchi & Telegram Bot */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (!isAdminUnlocked) {
                    handleRequireAdminPin('ai-analyst');
                  } else {
                    setActiveTab('ai-analyst');
                  }
                }}
                className={`col-span-2 p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                  activeTab === 'ai-analyst'
                    ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-stone-950 font-black border-amber-300 shadow-md'
                    : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 border-amber-500/30'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-400/20 flex items-center justify-center text-amber-400 shrink-0">
                    <Sparkles className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-amber-200 flex items-center gap-1.5">
                      <span>AI Tahlilchi & Xarid Maslahatchisi</span>
                      {!isAdminUnlocked && <Lock className="w-3 h-3 text-amber-400/70" />}
                    </div>
                    <div className="text-[10px] text-amber-300/80 mt-0.5">Xatolar tahlili, zakaz tavsiyalari va Telegram bot</div>
                  </div>
                </div>
                <span className="text-xs font-black text-stone-950 bg-amber-400 px-2.5 py-1 rounded-lg shrink-0 shadow-xs">
                  TG + AI
                </span>
              </button>

              {/* Telegram Mini App & Online Zakazlar Kassasi */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setActiveTab('telegram-orders');
                }}
                className={`col-span-2 p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                  activeTab === 'telegram-orders'
                    ? 'bg-sky-500 text-white font-black border-sky-400 shadow-md'
                    : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 border-sky-500/30'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
                    <Smartphone className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-sky-200 flex items-center gap-1.5">
                      <span>Telegram Mini App & Online Zakazlar</span>
                      {unprintedOrdersCount > 0 && (
                        <span className="px-1.5 py-0.2 bg-rose-500 text-white text-[9px] font-black rounded-full animate-pulse">
                          {unprintedOrdersCount} yangi
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-sky-300/80 mt-0.5">Avtomatik kassa tushumi va termal printer cheki</div>
                  </div>
                </div>
                <span className="text-xs font-black text-sky-950 bg-sky-400 px-2.5 py-1 rounded-lg shrink-0 shadow-xs">
                  Mini App
                </span>
              </button>

              {/* Rasmiy Rangli PDF Hisobotlar */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  handleOpenPdfReports();
                }}
                className="col-span-2 p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer bg-amber-950/40 hover:bg-amber-900/40 text-amber-200 border-amber-800/60"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                    <FileText className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-amber-200">Rasmiy Rangli PDF Hisobotlar</div>
                    <div className="text-[10px] text-amber-300/80 mt-0.5">Tugagan tovarlar zakazi, kunlik savdo va ombor hisoboti</div>
                  </div>
                </div>
                <span className="text-xs font-black text-stone-950 bg-amber-400 px-2.5 py-1 rounded-lg shrink-0 shadow-xs">
                  PDF
                </span>
              </button>

              {/* Excel / CSV Ommaviy Kirim */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsExcelImportModalOpen(true);
                }}
                className="col-span-2 p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer bg-emerald-950/40 hover:bg-emerald-900/40 text-emerald-200 border-emerald-800/60"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600/30 flex items-center justify-center text-emerald-400 shrink-0">
                    <FileSpreadsheet className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-emerald-200">Excel / CSV Ommaviy Tovar Yuklash</div>
                    <div className="text-[10px] text-emerald-300/80 mt-0.5">Jadval yuklash, narx va qoldiqlarni 1 kunda kiritish</div>
                  </div>
                </div>
                <span className="text-xs font-black text-white bg-emerald-600 px-2.5 py-1 rounded-lg shrink-0 shadow-xs">
                  Excel
                </span>
              </button>

              {/* Tovar Qaytarish (Vazvrat) */}
              <button
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  handleOpenVazvratModal();
                }}
                className="col-span-2 p-3.5 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer bg-rose-950/40 hover:bg-rose-900/40 text-rose-200 border-rose-800/60"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-rose-600/30 flex items-center justify-center text-rose-400 shrink-0">
                    <RotateCcw className="w-5 h-5 stroke-[2.2]" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-rose-200">Mijozdan Tovar Qaytarish (Vazvrat)</div>
                    <div className="text-[10px] text-rose-300/80 mt-0.5">Sotilgan tovarni qabul qilish, omborga qaytarish & chek</div>
                  </div>
                </div>
                <span className="text-xs font-black text-white bg-rose-600 px-2.5 py-1 rounded-lg shrink-0 shadow-xs">
                  Vazvrat
                </span>
              </button>
            </div>

            {/* Install button in mobile sheet */}
            <button
              onClick={() => {
                setIsMobileMenuOpen(false);
                setIsInstallModalOpen(true);
              }}
              className="w-full py-2.5 px-4 bg-stone-950 hover:bg-stone-800 border border-stone-800 rounded-2xl text-xs font-bold text-stone-300 flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Smartphone className="w-4 h-4 text-amber-400" />
              <span>Dasturni Telefonga O'rnatish Qo'llanmasi</span>
            </button>

            {/* REST API button in mobile sheet */}
            <button
              onClick={() => {
                setIsMobileMenuOpen(false);
                setIsApiModalOpen(true);
              }}
              className="w-full py-2.5 px-4 bg-cyan-950/40 hover:bg-cyan-900/40 border border-cyan-500/30 rounded-2xl text-xs font-bold text-cyan-300 flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Code2 className="w-4 h-4 text-cyan-400" />
              <span>REST API & 1C / Telegram Bot (v1.0)</span>
            </button>
          </div>
        </div>
      )}

      {/* Footer */}
      <footer className="no-print mt-auto border-t border-stone-200 bg-white py-4">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-500">
          <div className="flex items-center gap-2">
            <div className="w-5 h-5 rounded bg-amber-400 text-stone-950 font-bold flex items-center justify-center text-[10px]">
              B
            </div>
            <span className="font-semibold text-stone-800">
              {storeInfo.name} — Buxgalteriya & Hisobot Tizimi
            </span>
          </div>

          <div className="flex items-center gap-4 text-[11px]">
            <button
              onClick={() => setIsInstallModalOpen(true)}
              className="text-amber-600 hover:text-amber-800 font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Рабочий столga chiqarish</span>
            </button>
            <span>•</span>
            <span>{storeInfo.address}</span>
          </div>
        </div>
      </footer>
      </div>
      {isPromoOpen && isAdminUnlocked && (
        <PromoCatalogModal products={products} categories={categories} onClose={() => setIsPromoOpen(false)} />
      )}
    </div>
    </Suspense>
  );
}
