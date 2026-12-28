@echo off
setlocal
set "CRM_CHROME_EXE="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CRM_CHROME_EXE=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CRM_CHROME_EXE if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CRM_CHROME_EXE=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CRM_CHROME_EXE if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "CRM_CHROME_EXE=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not defined CRM_CHROME_EXE (
 echo Google Chrome topilmadi. Chrome o'rnating.
 pause
 exit /b 1
)
powershell -NoProfile -Command "$p=Get-CimInstance Win32_Printer | Where-Object Default; if (!$p -or $p.Name -notmatch 'XP[- _]?80') { Write-Host 'Windows asosiy printerini Xprinter XP-80 qilib tanlang.'; exit 1 }; Write-Host ('Printer: '+$p.Name)"
rem Internetsiz CRM yorlig'i bilan bir xil: printer XP-80 bo'lmasa ham CRM ochiladi, faqat ogohlantiriladi.
rem Shu profil bilan oldin ochilgan Chrome yopiladi: aks holda yangi bayroqlar (--kiosk-printing) qabul qilinmaydi.
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*BeelineCRM-AutoPrint*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
timeout /t 2 /nobreak >nul
echo CRM avtomatik printer rejimida ochilmoqda.
echo XP-80 qog'oz sozlamasi 80 mm bo'lishi kerak.
start "" "%CRM_CHROME_EXE%" --user-data-dir="%LOCALAPPDATA%\BeelineCRM-AutoPrint" --kiosk-printing --disable-print-preview --no-first-run --no-default-browser-check --app="https://77-81-138-243.sslip.io/"
endlocal
