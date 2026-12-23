import type { Product } from '../types';

const ACCESSORY_CATEGORIES = new Set([
  'AKSESUAR', 'AKSESUARLAR', 'AKSESSUAR', 'AKSESSUARLAR',
  'KABEL', 'KABELLAR', 'ZARYADNIK', 'ZARYADNIKLAR', 'ZARYADKA', 'ZARYADCHIKLAR',
  'AVTO AKSESSUARLAR', 'AVTO AKSESUARLAR', 'POWERBANK', 'POWERBANKLAR',
  'HIMOYA OYNALARI', 'STEKLO', 'NAUSHNIK', 'NAUSHNIKLAR', 'CHEXOL', 'CHEXOLLAR'
]);

export function isAccessoryCategory(category: string): boolean {
  return ACCESSORY_CATEGORIES.has(category.trim().replace(/\s+/g, ' ').toUpperCase());
}

/**
 * Telegram mini-app narxi: optom narx faqat aksessuarlarga ko'rsatiladi,
 * qolgan hamma tovar (ekran, batareya, krishka...) chakana narxda.
 * Optom narxi qo'yilmagan eski aksessuarlar ham chakana narxda qoladi.
 */
export function miniAppPrice(product: Pick<Product, 'wholesalePrice' | 'sellingPrice'> & { category?: string }): number {
  if (!isAccessoryCategory(String(product.category || ''))) return Number(product.sellingPrice);
  const wholesale = Number(product.wholesalePrice);
  return Number.isFinite(wholesale) && wholesale > 0 ? wholesale : Number(product.sellingPrice);
}
