// ─────────────────────────────────────────────────────────────────────────────
// MobileParser.ts  —  SpendLens SMS Parser (React Native / TypeScript)
// Mirrors the logic in engine.py + patterns.py exactly.
// Named-group syntax converted from Python (?P<name>) to JS (?<name>).
// ─────────────────────────────────────────────────────────────────────────────

// ─── Types ───────────────────────────────────────────────────────────────────

export type ParseStatus =
  | 'discarded'
  | 'ignored'
  | 'expense'
  | 'non_expense'
  | 'unclassified';

export interface Transaction {
  bank: string;
  type: string;
  channel: string;
  amount: number | null;
  currency: string;
  merchant: string;
  merchantRaw: string;
  cardLast4: string | null;
  accountLast4: string | null;
  date: string | null;
  upiRef: string | null;
  loanId: string | null;
  isExpense: boolean;
  action: string | null;
  smsRowId: number;
  templateMatched: string;
}

export interface ParseResult {
  status: ParseStatus;
  transaction?: Transaction;
  reason?: string;
  address?: string;
  smsRowId: number;
}

export interface AdbRow {
  rowId: number;
  address: string;
  dateMs: string;
  body: string;
}

// ─── Internal schema types ────────────────────────────────────────────────────

interface Template {
  regex: string;
  type: string;
  channel: string;
  action?: string;
  currency?: string;
}

interface BankConfig {
  sender_ids?: string[];
  alias_of?: string;
  templates: Record<string, Template>;
}

interface CleanupStep {
  rule: string;
  regex?: string;
  known_vpa_merchants?: Record<string, string>;
}

interface Rules {
  noise_filter: {
    keywords_case_insensitive: string[];
    sender_prefixes_to_ignore: string[];
  };
  banks: Record<string, BankConfig>;
  merchant_cleanup_rules: { steps: CleanupStep[] };
}

// ─── Rules (mirrors patterns.py RULES) ───────────────────────────────────────

const RULES: Rules = {
  noise_filter: {
    keywords_case_insensitive: [
      'OTP', 'One-Time Password', 'One Time Password',
      'is the OTP', 'OTPs are SECRET',
      'Personal Loan', 'pre-approved', 'pre-qualified',
      'Flexi loan limit', 'available for withdrawal',
      'limit increase', 'Mid-Month Advance',
      'EMI conversion', 'Convert your outstanding',
      'Convert your Kotak Credit Card bill',
      'Hellotune', 'Xstream Play', 'OTT',
      'recharge karein', 'recharge', 'Airtel pack',
      'Naukri', 'Apply Now -Naukri',
      'GlowRoad', 'Order Delivered',
      'IRCTC', 'Password changed',
      'missed call', 'not reachable',
      'credit score', 'CIBIL',
      'Bajaj Markets', 'T&C apply',
      'Upgrade now', 'upgrade your',
      'Assured Savings Plan', 'Kotak Life',
      'PVR INOX', 'hit theatres',
      'Shop on Amazon and Flipkart',
      'Reliance Digital',
      'Fixed Deposit', 'FD',
      'Biometric authentication',
      'App is activated',
      'managesi', 'Auto-Pay facility',
      'Standing Instruction', 'manage your Standing Instructions',
      'credit bureau', 'bureau records',
      '1% Cashback on Everything',
      'No more average benefits',
      'Check your credit',
      'Super Saver',
      'Superfan Week',
      'Unacademy', 'UPSC',
      'Swiggy. Click this link to track',
      'TRAI', 'RBI', 'sachet.rbi',
      'Airtel Finance', 'Airtel Axis Bank',
      'Ekart', 'Pickup Unsuccessful',
      'Please call back',
      'Can I call you later',
      'meeting, can you please text',
      'McDonalds fries',
      'data services',
      'YONO Net Banking',
      'axio', 'PayLater',
    ],
    sender_prefixes_to_ignore: [
      // Bajaj Finserv — OD drawdowns and repayments are not direct expenses
      'BAJAJF', 'BFLFIN', 'DBSBFL',
      'NAUKFF', 'GLOWRD', 'EKARTL', 'ARTLTV',
      'AIRTEL', 'AIRMCA', 'AIRSRY', 'AIRDOT', 'AIRFSC', 'ARWINF', 'AIRBIL', 'AIRBLK',
      'UNACDY', 'LINKDO', 'DWTRD', 'TRAIND', 'RBISAY',
      'SWIGGY', 'iPaytm', 'LIVPRS',
      'SBIBNK', 'SMLCSE', 'FINVUU',
      '650001', '650002', '650003', '650022', '650025',
      'JIOVOC', 'NSESMS', 'JAVVNL', 'PFINCO', 'IRCTCi',
    ],
  },

  banks: {
    ICICI: {
      sender_ids: ['ICICIT', 'ICICIO'],
      templates: {
        cc_spend_inr: {
          regex: '(?<currency>INR)\\s+(?<amount>[\\d,]*\\.?\\d+)\\s+spent using ICICI Bank Card XX(?<card_last4>\\d{4})\\s+on\\s+(?<date>\\d{2}-\\w{3}-\\d{2,4})\\s+on\\s+(?<merchant>.+?)\\.\\s*Avl Limit',
          type: 'debit',
          channel: 'credit_card',
        },
        cc_spend_forex: {
          regex: '(?<currency>[A-Z]{3})\\s+(?<amount>[\\d,]*\\.?\\d+)\\s+spent using ICICI Bank Card XX(?<card_last4>\\d{4})\\s+on\\s+(?<date>\\d{2}-\\w{3}-\\d{2,4})\\s+on\\s+(?<merchant>.+?)\\.\\s*Avl Limit',
          type: 'debit',
          channel: 'credit_card',
        },
        cc_debit_upi: {
          regex: 'ICICI Bank Credit Card XX(?<card_last4>\\d{4})\\s+debited for\\s+(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+on\\s+(?<date>\\d{2}-\\w{3}-\\d{2,4})\\s+for\\s+(?<merchant>.+?)\\.\\s*To dispute',
          type: 'debit',
          channel: 'credit_card_upi',
        },
        cc_standing_instruction_debit: {
          regex: 'processed payment of\\s+(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+to Merchant\\s+(?<merchant>.+?),\\s*as per Standing Instruction\\s+\\S+\\s+on\\s+(?<date>[\\d/]+)\\s+for ICICI Bank Credit Card\\s+(?<card_last4>\\d{4})',
          type: 'debit',
          channel: 'credit_card_autopay',
        },
        cc_refund: {
          regex: '(?<merchant>.+?)\\s+refund of\\s+(?:Rs\\.?|INR)\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+credited to your ICICI Bank Credit Card XX(?<card_last4>\\d{4})\\s+on\\s+(?<date>[\\d-]+\\w*-\\d{2,4})',
          type: 'credit_refund',
          channel: 'credit_card',
          currency: 'INR',
        },
        cc_payment_received: {
          regex: 'Payment of\\s+(?:Rs\\.?|INR)\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+has been received on your ICICI Bank Credit Card XX(?<card_last4>\\d{4})',
          type: 'credit_payment',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        card_service_notification: {
          regex: 'Your request for .+? on ICICI Bank Credit Card\\s+(?<card_last4>\\d{4})\\s+has been processed successfully',
          type: 'informational',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
      },
    },

    Kotak: {
      sender_ids: ['KOTAKB'],
      templates: {
        cc_spend: {
          regex: '(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+spent on Kotak (?:Credit Card|Bank Card)\\s+x(?<card_last4>\\d{4})\\s+on\\s+(?<date>\\d{2}-\\w{3}-\\d{4})\\s+at\\s+(?<merchant>.+?)\\.\\s*Avl limit',
          type: 'debit',
          channel: 'credit_card',
        },
        ac_upi_send: {
          regex: 'Sent Rs\\.(?<amount>[\\d,]+\\.?\\d*)\\s+from Kotak Bank AC X(?<account_last4>\\d{4})\\s+to\\s+(?<merchant_vpa>\\S+?)\\s+on\\s+(?<date>[\\d-]+)\\.UPI Ref\\s+(?<upi_ref>\\d+)',
          type: 'debit',
          channel: 'account_upi',
          currency: 'INR',
        },
        ac_upi_receive: {
          regex: 'Received Rs\\.(?<amount>[\\d,]+\\.?\\d*)\\s+in your Kotak Bank AC X(?<account_last4>\\d{4})\\s+from\\s+(?<sender_vpa>\\S+?)\\s+on\\s+(?<date>[\\d-]+)\\.UPI Ref',
          type: 'credit_receive',
          channel: 'account_upi',
          action: 'IGNORE_FOR_EXPENSES',
        },
        ac_neft_credit: {
          regex: 'Rs\\.?\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+credited to your Kotak Bank a\\/c XX(?<account_last4>\\d{4})\\s+via NEFT from beneficiary\\s+(?<sender>.+?)\\.',
          type: 'credit_neft',
          channel: 'account_neft',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_statement: {
          regex: '(?<month>\\w{3}-\\d{2})\\s+statement for Credit Card X(?<card_last4>\\d{4})\\s+Total Due:\\s+INR\\s+(?<total_due>[\\d.]+)',
          type: 'statement',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_autopay_activated: {
          regex: 'Auto-Pay activated on Kotak Card x(?<card_last4>\\d{4})\\s+for\\s+(?<merchant>.+?)\\s+from\\s+(?<date>[\\d/]+)\\s+for\\s+INR\\s+(?<amount>[\\d,.]+)',
          type: 'autopay_setup',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
      },
    },

    IndusInd: {
      sender_ids: ['INDUSB', 'INDUSO', 'INDUSA'],
      templates: {
        cc_spend: {
          regex: '(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+spent on IndusInd Card XX(?<card_last4>\\d{4})\\s+on\\s+(?<date>[\\d-]+(?:\\s+[\\d:]+\\s*(?:am|pm))?)\\s+at\\s+(?<merchant>.+?)\\.\\s*Avl Lmt',
          type: 'debit',
          channel: 'credit_card',
        },
        cc_refund: {
          regex: 'refund of\\s+(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+from\\s+(?<merchant>.+?)\\s+has been credited to your IndusInd Bank Credit Card XX(?<card_last4>\\d{4})\\s+on\\s+(?<date>[\\d-]+\\w*-\\d{2,4})',
          type: 'credit_refund',
          channel: 'credit_card',
        },
        cc_payment_received: {
          regex: 'Payment of\\s+(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+towards your IndusInd Bank Credit Card\\s+on\\s+(?<date>[\\d/]+)',
          type: 'credit_payment',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_statement: {
          regex: 'Credit\\s*[Cc]ard\\s*(?:xx|XX)(?<card_last4>\\d{4})\\s+Total due\\s+INR\\s+(?<total_due>[\\d,.]+)\\s+Min due\\s+INR\\s+(?<min_due>[\\d,.]+)',
          type: 'statement',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_loan_notification: {
          regex: 'Interest Rate on your IndusInd Bank Credit Card Loan',
          type: 'informational',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
      },
    },

    YesBank: {
      sender_ids: ['YESBNK'],
      templates: {
        cc_statement: {
          regex: 'YES BANK Credit Card XX(?<card_last4>\\d{4})\\s+(?<month>\\w{3}-\\d{2})\\s+statement:\\s+Total due\\s+INR\\s+(?<total_due>[\\d,.]+)\\s+Min due\\s+INR\\s+(?<min_due>[\\d,.]+)\\s+Due by\\s+(?<due_date>[\\d-]+\\w*-\\d{4})',
          type: 'statement',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_payment_received: {
          regex: 'payment of\\s+Rs\\.?(?<amount>[\\d,]+\\.?\\d*)\\s+is received towards your YES BANK Credit Card ending\\s+(?<card_last4>\\d{4})',
          type: 'credit_payment',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
      },
    },

    BajajFinserv: {
      sender_ids: ['BAJAJF', 'BFLFIN', 'DBSBFL'],
      templates: {
        dbs_supercard_spend: {
          regex: '(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+spent on Bajaj Finserv DBS Bank SuperCard \\*\\*(?<card_last4>\\d{4})\\s+on\\s+(?<date>\\d{8}\\s+[\\d:]+)\\s+at\\s+(?<merchant>.+?)\\s{2,}Avl limit',
          type: 'debit',
          channel: 'credit_card',
        },
        dbs_supercard_refund: {
          regex: 'refund from\\s+(?<merchant>.+?)\\s+has been credited to your Bajaj Finserv DBS Bank SuperCard \\*\\*(?<card_last4>\\d{4})',
          type: 'credit_refund',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        dbs_supercard_payment_due: {
          regex: 'Payment for your Bajaj Finserv DBS Bank SuperCard \\*\\*(?<card_last4>\\d{4})\\s+is due on\\s+(?<due_date>[\\d-]+)',
          type: 'payment_reminder',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        flexi_loan_emi_received: {
          regex: 'EMI\\s+(?:Received|received)!\\s+EMI\\s+Rs\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+for\\s+(?<period>\\w{3}-\\d{2})\\s+towards loan no\\.\\s+(?<loan_id>\\S+)',
          type: 'loan_emi',
          channel: 'flexi_loan',
          action: 'TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE',
        },
        flexi_loan_drawdown: {
          regex: 'Drawdown\\s+Rs\\.?\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+made on\\s+(?<date>[\\d-]+)\\s+towards your loan a\\/c no\\.?\\s+(?<loan_id>\\S+)\\s+processed',
          type: 'loan_drawdown',
          channel: 'flexi_loan',
          action: 'TAG_AS_LOAN_DISBURSEMENT_NOT_EXPENSE',
        },
        flexi_loan_part_payment: {
          regex: 'Part Payment\\s+Rs\\.?\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+dated\\s+(?<date>[\\d-]+\\w*-\\d{2,4})\\s+successfully credited toward loan no\\.?\\s+(?<loan_id>\\S+)',
          type: 'loan_part_payment',
          channel: 'flexi_loan',
          action: 'TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE',
        },
        flexi_loan_part_payment_credited: {
          regex: 'Part Payment dated\\s+(?<date>[\\d-]+\\w*-\\d{4})\\s+of\\s+Rs\\.?\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+successfully credited for loan no\\.?\\s+(?<loan_id>\\S+)',
          type: 'loan_part_payment',
          channel: 'flexi_loan',
          action: 'TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE',
        },
        flexi_loan_part_payment_received: {
          regex: 'Part payment of\\s+Rs\\.?\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+received for loan\\s+(?<loan_id>\\S+)',
          type: 'loan_part_payment',
          channel: 'flexi_loan',
          action: 'TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE',
        },
        flexi_loan_amc: {
          regex: 'Annual maintenance charge of\\s+Rs\\.?\\s*(?<amount>[\\d,]+\\.?\\d*)\\s+towards your Flexi Loan a\\/c no\\s+(?<loan_id>\\S+)',
          type: 'loan_fee',
          channel: 'flexi_loan',
          action: 'TAG_AS_BANK_FEE',
        },
        flexi_loan_drawdown_promo: {
          regex: "You've used \\d+% of your Flexi Loan.*cashback",
          type: 'promotional',
          channel: 'flexi_loan',
          action: 'DISCARD',
        },
      },
    },

    DBS: {
      sender_ids: ['DBSBFL'],
      alias_of: 'BajajFinserv',
      templates: {},
    },

    AUBank: {
      sender_ids: ['AUBANK'],
      templates: {
        cc_statement: {
          regex: 'AU LIT Credit Card XX(?<card_last4>\\d{4})\\s+Statement.*?Min amt due:\\s+Rs\\.?\\s*(?<min_due>[\\d,.\\-]+)\\s+Total amt due:\\s+Rs\\.?\\s*(?<total_due>[\\d,.\\-]+)\\s+Payment due date:\\s+(?<due_date>\\d+\\s+\\w+\\s+\\d{4})',
          type: 'statement',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_payment_received: {
          regex: 'Payment of\\s+(?<currency>INR)\\s+(?<amount>[\\d,]+\\.?\\d*)\\s+was credited to your Card\\s*(?:xx|XX)(?<card_last4>\\d{4})\\s+on\\s+(?<date>[\\d/]+)',
          type: 'credit_payment',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
        cc_credit_balance: {
          regex: 'Credit balance of\\s+(?<currency>INR)\\s+(?<amount>[\\d,.\\-]+)\\s+on your LIT Credit Card',
          type: 'informational',
          channel: 'credit_card',
          action: 'IGNORE_FOR_EXPENSES',
        },
      },
    },

    AxisBank: {
      sender_ids: ['ABORIG', 'AXISBK'],
      templates: {},
    },
  },

  merchant_cleanup_rules: {
    steps: [
      {
        rule: 'strip_payment_gateway_prefixes',
        regex: '^(?:PYU\\*|PAY\\*|PHP\\*|BILLDESK\\*|RAZORPAY\\*)\\s*',
      },
      {
        rule: 'strip_upi_ref_prefix',
        regex: '^UPI-\\d+-',
      },
      {
        rule: 'extract_vpa_merchant_name',
        known_vpa_merchants: {
          'cred.club': 'CRED',
          'bharatpe': 'BharatPe',
          'amazonpaylaterrepaymentshfc': 'Amazon Pay Later',
          'appleservices': 'Apple Services',
          'jaipurvvnl': 'Jaipur VVNL',
          'loanspay': 'Loan Payment',
        },
      },
      {
        rule: 'trim_and_normalize',
      },
    ],
  },
};

// ─── Compiled template cache type ─────────────────────────────────────────────

interface CompiledTemplate {
  key: string;
  tpl: Template;
  re: RegExp;
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function toTitleCase(str: string): string {
  return str.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

/** ADB SMS dump row regex — matches "Row: N address=..., date=..., body=..." */
const ADB_ROW_RE = /^Row:\s*(\d+)\s+address=([^,]+),\s*date=(\d+),\s*body=([\s\S]*)/;

/**
 * Parse a single (possibly multi-line) ADB SMS dump record.
 * The body may span multiple lines; pass the full accumulated string.
 */
export function parseAdbRow(raw: string): AdbRow | null {
  const m = raw.trim().match(ADB_ROW_RE);
  if (!m) return null;
  return {
    rowId: parseInt(m[1], 10),
    address: m[2].trim(),
    dateMs: m[3],
    body: m[4].trim(),
  };
}

// ─── MobileParser class ───────────────────────────────────────────────────────

export class MobileParser {
  private readonly noiseKeywords: string[];
  private readonly noisePrefixes: string[];
  private readonly banks: Record<string, BankConfig>;
  private readonly cleanupSteps: CleanupStep[];
  private readonly compiled: Record<string, CompiledTemplate[]>;

  constructor(rules: Rules = RULES) {
    const nf = rules.noise_filter;
    this.noiseKeywords = nf.keywords_case_insensitive.map((k) => k.toLowerCase());
    this.noisePrefixes = nf.sender_prefixes_to_ignore.map((p) => p.toUpperCase());
    this.banks = rules.banks;
    this.cleanupSteps = rules.merchant_cleanup_rules.steps;

    // Pre-compile all bank template regexes at construction time
    this.compiled = {};
    for (const [bankName, bankData] of Object.entries(this.banks)) {
      if (bankData.alias_of) continue;
      const entries: CompiledTemplate[] = [];
      for (const [tplKey, tpl] of Object.entries(bankData.templates)) {
        if (!tpl.regex) continue;
        try {
          entries.push({ key: tplKey, tpl, re: new RegExp(tpl.regex, 'is') });
        } catch (e) {
          console.warn(`[MobileParser] Bad regex in ${bankName}.${tplKey}:`, e);
        }
      }
      this.compiled[bankName] = entries;
    }
  }

  // ── Step 1-3: Noise filter ──────────────────────────────────────────────────

  private isNoise(address: string, body: string): [boolean, string | null] {
    const addrUpper = address.toUpperCase();

    // Strip leading carrier code: "AD-", "AX-", "VM-", "JD-", etc.
    const senderCore = addrUpper.replace(/^[A-Z]{2}-/, '');

    // Step 1 — sender prefix block-list
    for (const prefix of this.noisePrefixes) {
      if (senderCore.startsWith(prefix)) {
        return [true, `sender_prefix:${prefix}`];
      }
    }

    // Step 2 — address suffix rules
    if (addrUpper.endsWith('-P')) {
      return [true, 'suffix:-P (promotional)'];
    }

    const bodyLower = body.toLowerCase();
    if (addrUpper.endsWith('-T')) {
      const otpSignals = ['otp', 'one-time password', 'one time password', 'is the otp', 'otps are secret'];
      if (otpSignals.some((sig) => bodyLower.includes(sig))) {
        return [true, 'suffix:-T with OTP signal'];
      }
    }

    // Step 3 — body keyword scan
    for (const kw of this.noiseKeywords) {
      if (bodyLower.includes(kw)) {
        return [true, `keyword:${kw}`];
      }
    }

    return [false, null];
  }

  // ── Step 4: Bank identification ─────────────────────────────────────────────

  private identifyBank(address: string): string | null {
    const addrUpper = address.toUpperCase();
    for (const [bankName, bankData] of Object.entries(this.banks)) {
      if (bankData.alias_of) continue;
      for (const senderId of bankData.sender_ids ?? []) {
        if (addrUpper.includes(senderId.toUpperCase())) {
          return bankName;
        }
      }
    }
    return null;
  }

  // ── Merchant cleanup pipeline ───────────────────────────────────────────────

  private cleanMerchant(raw: string): string {
    let merchant = raw.trim();

    for (const step of this.cleanupSteps) {
      switch (step.rule) {
        case 'strip_payment_gateway_prefixes':
        case 'strip_upi_ref_prefix':
          if (step.regex) {
            merchant = merchant.replace(new RegExp(step.regex, 'i'), '');
          }
          break;

        case 'extract_vpa_merchant_name': {
          const known = step.known_vpa_merchants ?? {};
          let matched = false;
          for (const [vpaPrefix, cleanName] of Object.entries(known)) {
            if (merchant.toLowerCase().startsWith(vpaPrefix.toLowerCase())) {
              merchant = cleanName;
              matched = true;
              break;
            }
          }
          if (!matched && merchant.includes('@')) {
            let prefix = merchant.split('@')[0];
            prefix = prefix.replace(/\d+$/, '').replace(/[._-]$/, '');
            if (prefix) merchant = prefix;
          }
          break;
        }

        case 'trim_and_normalize':
          merchant = merchant.replace(/\s+/g, ' ').trim();
          merchant = toTitleCase(merchant);
          break;
      }
    }

    return merchant;
  }

  // ── Step 5: Template matching ───────────────────────────────────────────────

  private matchTemplate(bankName: string, body: string, rowId: number): Transaction | null {
    const bankData = this.banks[bankName];

    // Resolve alias (e.g. DBS → BajajFinserv)
    const resolvedBank = bankData.alias_of ?? bankName;

    for (const { key: tplKey, tpl, re } of this.compiled[resolvedBank] ?? []) {
      const m = body.match(re);
      if (!m?.groups) continue;

      const g = m.groups;
      const merchantRaw = g.merchant ?? g.merchant_vpa ?? '';
      const merchant = merchantRaw ? this.cleanMerchant(merchantRaw) : '';

      const amountStr = (g.amount ?? '').replace(/,/g, '');
      const amount = amountStr ? parseFloat(amountStr) : null;

      return {
        bank: resolvedBank,
        type: tpl.type,
        channel: tpl.channel,
        amount,
        currency: g.currency ?? tpl.currency ?? 'INR',
        merchant,
        merchantRaw,
        cardLast4: g.card_last4 ?? null,
        accountLast4: g.account_last4 ?? null,
        date: g.date ?? null,
        upiRef: g.upi_ref ?? null,
        loanId: g.loan_id ?? null,
        isExpense: tpl.type === 'debit' || tpl.type === 'credit_refund' || tpl.type === 'credit',
        action: tpl.action ?? null,
        smsRowId: rowId,
        templateMatched: `${resolvedBank}.${tplKey}`,
      };
    }

    return null;
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Process a single SMS message.
   *
   * Primary entry point for live SMS reading in React Native
   * (e.g. via react-native-sms-retriever or a native module).
   */
  processSms(rowId: number, address: string, body: string): ParseResult {
    // Steps 1-3: noise gate
    const [noisy, reason] = this.isNoise(address, body);
    if (noisy) {
      return { status: 'discarded', reason: reason ?? undefined, smsRowId: rowId };
    }

    // Step 4: bank identification
    const bank = this.identifyBank(address);
    if (!bank) {
      return { status: 'unclassified', reason: 'no_bank_match', address, smsRowId: rowId };
    }

    // Step 5: template matching
    const tx = this.matchTemplate(bank, body, rowId);
    if (!tx) {
      return { status: 'unclassified', reason: `no_template_match:${bank}`, address, smsRowId: rowId };
    }

    // Step 6: action routing
    const action = tx.action ?? '';
    if (action === 'DISCARD') {
      return { status: 'discarded', reason: 'template_action:DISCARD', smsRowId: rowId };
    }
    if (action.startsWith('IGNORE')) {
      return { status: 'ignored', transaction: tx, smsRowId: rowId };
    }

    return {
      status: tx.isExpense ? 'expense' : 'non_expense',
      transaction: tx,
      smsRowId: rowId,
    };
  }

  /**
   * Process a full ADB SMS dump provided as a string.
   *
   * Handles multi-line bodies — continuation lines (not starting with "Row:")
   * are appended to the previous row's body before parsing, matching the
   * behaviour of engine.py's process_file().
   *
   * Usage in React Native (e.g. via RNFS):
   *   const content = await RNFS.readFile(path, 'utf8');
   *   const results = parser.processAdbDump(content, 50);
   */
  processAdbDump(content: string, limit?: number): ParseResult[] {
    const results: ParseResult[] = [];
    const lines = content.split('\n');
    let pending: string | null = null;

    const flush = (raw: string): boolean => {
      const row = parseAdbRow(raw);
      if (row) {
        results.push(this.processSms(row.rowId, row.address, row.body));
      }
      return limit !== undefined && results.length >= limit;
    };

    for (const line of lines) {
      if (line.trimStart().startsWith('Row:')) {
        if (pending !== null && flush(pending)) return results;
        pending = line + '\n';
      } else if (pending !== null) {
        pending += line + '\n'; // continuation: append to current body
      }
    }

    if (pending !== null && (limit === undefined || results.length < limit)) {
      flush(pending);
    }

    return results;
  }
}
