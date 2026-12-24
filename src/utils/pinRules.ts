/** Oson topiladigan PIN: 1111, 1234, 4321, 1212 kabi. Server va ilova bir xil qoidani ishlatadi. */
export function weakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = [...pin].map(Number);
  const step = digits[1] - digits[0];
  if (Math.abs(step) === 1 && digits.every((d, i) => i === 0 || d - digits[i - 1] === step)) return true;
  return pin.length % 2 === 0 && pin === pin.slice(0, 2).repeat(pin.length / 2);
}

/** Rahbar PINi almashtirilishi kerakmi: 6 xonadan qisqa yoki oson. */
export const ownerPinNeedsChange = (pin: string) => pin.length < 6 || weakPin(pin);

export const PIN_WARNING_KEY = 'mp.ownerPinWeak';
