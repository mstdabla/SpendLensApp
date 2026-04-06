const CURRENCY_MARKER  = /rs\.?|inr|₹|usd|\$/i;
const TRANSACTION_ACTION = /debited|credited|spent|paid|received|deducted|withdrawal|txn|refund|refunded|reversed|reversal|cashback|cash\s*back|waived|reward|reimburs/i;
const OTP_PATTERN      = /otp|one time password|code is|verification code|valid for/i;

export function isFinancialSMS(messageBody: string): boolean {
  return (
    CURRENCY_MARKER.test(messageBody) &&
    TRANSACTION_ACTION.test(messageBody) &&
    !OTP_PATTERN.test(messageBody)
  );
}
