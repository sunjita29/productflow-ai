/** GS1 check digit validation for GTIN-8/12/13/14. */
export function isValidGtin(value: string | null | undefined): boolean {
  if (!value || !/^\d{8}$|^\d{12,14}$/.test(value)) return false;
  const digits = value.split("").map(Number);
  const check = digits.pop()!;
  let sum = 0;
  digits.reverse().forEach((d, i) => (sum += d * (i % 2 === 0 ? 3 : 1)));
  return (10 - (sum % 10)) % 10 === check;
}

export function withCheckDigit(body: string): string {
  const digits = body.split("").map(Number).reverse();
  let sum = 0;
  digits.forEach((d, i) => (sum += d * (i % 2 === 0 ? 3 : 1)));
  return body + ((10 - (sum % 10)) % 10);
}
