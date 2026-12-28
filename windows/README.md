# Windows 11 Pro: XP-80 avtomatik chek

1. Windows Settings > Bluetooth & devices > Printers & scanners orqali "Let Windows manage my default printer"ni o'chiring.
2. Xprinter XP-80 ni asosiy printer qilib belgilang. Printing preferences'da 80 mm rulon formatini tanlang. Avval Windows test page chiqarib tekshiring.
3. CRM → Sozlamalar → "Online CRM: avtomatik chek" bo'limidan CRM-AvtoPrint.cmd faylini yuklab (manba: `public/downloads/CRM-AvtoPrint.cmd`), ish stoliga qo'ying va ikki marta bosing.
4. Savdoni shu ochilgan CRM oynasida bajaring. "Sotuvdan so'ng darhol chek oynasini ochish" belgilangan bo'lsin.
5. Chiqim tasdiqlanganda chek chop etish chaqiriladi. Chrome --kiosk-printing rejimi asosiy printerga tasdiqsiz yuboradi.

Bu yorliq alohida Chrome profilidan foydalanadi. Oddiy Chrome yoki o'rnatilgan PWA yorlig'i orqali ochilsa, tasdiqlash oynasi chiqadi.
Printer yuborilgan ishni qabul qilganini CRM aniqlay olmaydi. Yozuv qayta chop kerak bo'lsa, mavjud chekdagi "Printerga chiqarish"ni bosing; savdoni yana tasdiqlamang.
PDF tugmasi faylni saqlash uchun qoladi.
Avtomatik rejimda faqat CRM uchun ushbu oynadan foydalaning: undagi chop etish so'rovlari tasdiqsiz asosiy printerga yuboriladi.

## Internetsiz CRM (Mahalliy CRM) bilan avtomatik chek

"Mobile Parts CRM" yorlig'i (Install-CRM.cmd yaratadi) mahalliy CRMni (`127.0.0.1:3318`) Chrome'da xuddi shu `--kiosk-printing` rejimida, alohida `BeelineCRM-OfflinePrint` profili bilan ochadi. Internet bo'lmasa ham chek XP-80 ga tasdiqsiz chiqadi. Chrome o'rnatilmagan bo'lsa, CRM oddiy brauzerda ochiladi va chek printer oynasi orqali chiqadi.

Install-CRM.cmd ish stoliga yana bitta yorliq qo'yadi: "Mobile Parts CRM Online". U VPS'dagi online CRMni xuddi shu `--kiosk-printing` rejimida (`BeelineCRM-AutoPrint` profili, CRM-AvtoPrint.cmd bilan bir xil) ochadi. Shunday qilib online va internetsiz CRM chekni bir xil — tasdiqsiz — chiqaradi. Alohida CRM-AvtoPrint.cmd yuklash shart emas.
