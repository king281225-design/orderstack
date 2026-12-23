/** Indian mobile number check, shared by the signup form and the signup action. */

export const PHONE_ERROR = "Wrong number. Please enter a correct 10-digit mobile number.";

/** Returns the bare 10 digits, or null if this can't be a real Indian mobile number. */
export function normalizeIndianMobile(input: string): string | null {
  let digits = input.trim().replace(/[\s-]/g, "");
  if (digits.startsWith("+91")) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  // Indian mobiles are 10 digits starting 6-9.
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  // Common made-up entries: 9999999999, 9876543210.
  if (/^(\d)\1{9}$/.test(digits) || digits === "9876543210") return null;
  return digits;
}
