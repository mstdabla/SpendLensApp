RULES = {
  "schema_version": "1.0.0",
  "app": "SpendLens",
  "description": "SMS transaction parser rules — static Regex/Loop patterns for mobile-first, battery-efficient expense extraction.",
  "last_updated": "2026-04-05",

  "noise_filter": {
    "description": "Pre-filter: discard SMS matching ANY of these before running bank parsers. Saves CPU cycles on ~70% of inbox.",
    "keywords_case_insensitive": [
      "OTP", "One-Time Password", "One Time Password",
      "is the OTP", "OTPs are SECRET",
      "Personal Loan", "pre-approved", "pre-qualified",
      "Flexi loan limit", "available for withdrawal",
      "limit increase", "Mid-Month Advance",
      "EMI conversion", "Convert your outstanding",
      "Convert your Kotak Credit Card bill",
      "Hellotune", "Xstream Play", "OTT",
      "recharge karein", "recharge", "Airtel pack",
      "Naukri", "Apply Now -Naukri",
      "GlowRoad", "Order Delivered",
      "IRCTC", "Password changed",
      "missed call", "not reachable",
      "credit score", "CIBIL",
      "Bajaj Markets", "T&C apply",
      "Upgrade now", "upgrade your",
      "Assured Savings Plan", "Kotak Life",
      "PVR INOX", "hit theatres",
      "Shop on Amazon and Flipkart",
      "Reliance Digital",
      "Fixed Deposit", "FD",
      "Biometric authentication",
      "App is activated",
      "managesi", "Auto-Pay facility",
      "Standing Instruction", "manage your Standing Instructions",
      "credit bureau", "bureau records",
      "1% Cashback on Everything",
      "No more average benefits",
      "Check your credit",
      "Super Saver",
      "Superfan Week",
      "Unacademy", "UPSC",
      "Swiggy. Click this link to track",
      "TRAI", "RBI", "sachet.rbi",
      "Airtel Finance", "Airtel Axis Bank",
      "Ekart", "Pickup Unsuccessful",
      "Please call back",
      "Can I call you later",
      "meeting, can you please text",
      "McDonalds fries",
      "data services",
      "YONO Net Banking",
      "axio", "PayLater"
    ],
    "sender_prefixes_to_ignore": [
      "NAUKFF", "GLOWRD", "EKARTL", "ARTLTV",
      "AIRTEL", "AIRMCA", "AIRSRY", "AIRDOT", "AIRFSC", "ARWINF", "AIRBIL", "AIRBLK",
      "UNACDY", "LINKDO", "DWTRD", "TRAIND", "RBISAY",
      "SWIGGY", "iPaytm", "LIVPRS",
      "SBIBNK", "SMLCSE", "FINVUU",
      "650001", "650002", "650003", "650022", "650025",
      "JIOVOC", "NSESMS", "JAVVNL", "PFINCO", "IRCTCi"
    ],
    "address_suffix_type_map": {
      "-P": "promotional",
      "-T": "transactional_otp_likely",
      "-G": "government",
      "-S": "service_or_transactional"
    },
    "quick_reject_rule": "If address ends with '-P', discard immediately (promotional). If address ends with '-T', check for OTP keywords and discard. Only process '-S' suffix messages through bank parsers."
  },

  "banks": {

    "ICICI": {
      "sender_ids": ["ICICIT", "ICICIO"],
      "templates": {

        "cc_spend_inr": {
          "description": "Credit card spend alert in INR — online/POS/subscription.",
          "sample": "INR 299.00 spent using ICICI Bankard XX0005 on 24-Mar-26 on YOUTUBEGOOGLE. Avl Limit: INR 2,72,789.88. If not you, call 1800 2662/SMS BLOCK 0005 to 9215676766.",
          "regex": r"(?P<currency>INR)\s+(?P<amount>[\d,]*\.?\d+)\s+spent using ICICI Bank Card XX(?P<card_last4>\d{4})\s+on\s+(?P<date>\d{2}-\w{3}-\d{2,4})\s+on\s+(?P<merchant>.+?)\.\s*Avl Limit",
          "type": "debit",
          "channel": "credit_card",
          "merchant_rule": "text after 'on <date> on ' up to the period before 'Avl Limit'. Trim trailing dots/spaces."
        },

        "cc_spend_forex": {
          "description": "Credit card spend alert in foreign currency (USD, EUR, GBP, etc.).",
          "sample": "USD 23.60 spent using ICICI Bank Card XX8007 on 04-Apr-26 on ANTHROPIC, PBC. Avl Limit: INR 2,98,644.87.",
          "regex": r"(?P<currency>[A-Z]{3})\s+(?P<amount>[\d,]*\.?\d+)\s+spent using ICICI Bank Card XX(?P<card_last4>\d{4})\s+on\s+(?P<date>[\d]{2}-\w{3}-\d{2,4})\s+on\s+(?P<merchant>.+?)\.\s*Avl Limit",
          "type": "debit",
          "channel": "credit_card",
          "merchant_rule": "Same as cc_spend_inr. Works for any 3-letter ISO currency code."
        },

        "cc_debit_upi": {
          "description": "Credit card debited via UPI — merchant embedded in UPI ref string.",
          "sample": "ICICI Bank Credit Card XX7002 debited for INR 211.00 on 22-Mar-26 for UPI-644709568138-S S Ente. To dispute call 18001080/SMS BLOCK 7002 to 9215676766",
          "regex": r"ICICI Bank Credit Card XX(?P<card_last4>\d{4})\s+debited for\s+(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+on\s+(?P<date>[\d]{2}-\w{3}-\d{2,4})\s+for\s+(?P<merchant>.+?)\.\s*To dispute",
          "type": "debit",
          "channel": "credit_card_upi",
          "merchant_rule": "text after 'for ' (second occurrence, after date) up to period before 'To dispute'. If starts with 'UPI-', strip the UPI ref number prefix (digits followed by dash) to get merchant name."
        },

        "cc_standing_instruction_debit": {
          "description": "Auto-pay / Standing Instruction actually processed — real spend.",
          "sample": "We have successfully processed payment of INR 299.00 to Merchant YouTube, as per Standing Instruction YD4CPXdYoj on 24/03/2026 for ICICI Bank Credit Card 0005.",
          "regex": r"processed payment of\s+(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+to Merchant\s+(?P<merchant>.+?),\s*as per Standing Instruction\s+\S+\s+on\s+(?P<date>[\d/]+)\s+for ICICI Bank Credit Card\s+(?P<card_last4>\d{4})",
          "type": "debit",
          "channel": "credit_card_autopay",
          "merchant_rule": "text between 'to Merchant ' and the comma before 'as per'."
        },

        "cc_refund": {
          "description": "Refund credited back to ICICI credit card.",
          "sample": "MEDICAL COUNSELLING SER refund of Rs 25,265.50 credited to your ICICI Bank Credit Card XX7002 on 04-APR-26.",
          "regex": r"(?P<merchant>.+?)\s+refund of\s+(?:Rs\.?|INR)\s*(?P<amount>[\d,]+\.?\d*)\s+credited to your ICICI Bank Credit Card XX(?P<card_last4>\d{4})\s+on\s+(?P<date>[\d-]+\w*-\d{2,4})",
          "type": "credit_refund",
          "channel": "credit_card",
          "currency": "INR",
          "merchant_rule": "All text before 'refund of'. Trim whitespace."
        },

        "cc_payment_received": {
          "description": "Bill payment received on credit card — NOT a spend. Ignore for expense tracking.",
          "sample": "Payment of Rs 5,306.14 has been received on your ICICI Bank Credit Card XX0005 through Bharat Bill Payment System on 31-MAR-26.",
          "regex": r"Payment of\s+(?:Rs\.?|INR)\s*(?P<amount>[\d,]+\.?\d*)\s+has been received on your ICICI Bank Credit Card XX(?P<card_last4>\d{4})",
          "type": "credit_payment",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "card_service_notification": {
          "description": "Service notifications on ICICI card (international usage enable/disable, limit changes, etc.) — NOT a spend.",
          "sample": "Your request for enabling international online usage on ICICI Bank Credit Card 8007 has been processed successfully.",
          "regex": r"Your request for .+? on ICICI Bank Credit Card\s+(?P<card_last4>\d{4})\s+has been processed successfully",
          "type": "informational",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        }
      }
    },

    "Kotak": {
      "sender_ids": ["KOTAKB"],
      "templates": {

        "cc_spend": {
          "description": "Credit card spend at merchant — POS, online, or UPI routed through CC.",
          "sample": "INR 516 spent on Kotak Credit Card x6886 on 24-Mar-2026 at BLINK COMMERCE PVT LTD. Avl limit INR 303692.9 Fraud?",
          "regex": r"(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+spent on Kotak (?:Credit Card|Bank Card)\s+x(?P<card_last4>\d{4})\s+on\s+(?P<date>[\d]{2}-\w{3}-\d{4})\s+at\s+(?P<merchant>.+?)\.\s*Avl limit",
          "type": "debit",
          "channel": "credit_card",
          "merchant_rule": "text between 'at ' and the period before 'Avl limit'. If merchant starts with 'UPI-' followed by digits and dash, strip that UPI prefix to get clean merchant name (e.g., 'UPI-646122552601-MURUG' → 'MURUG')."
        },

        "ac_upi_send": {
          "description": "UPI debit from Kotak savings account.",
          "sample": "Sent Rs.75.00 from Kotak Bank AC X2853 to appleservices.bdsi@icici on 04-04-26.UPI Ref 109524834054. Not you, https://kotak.com/KBANKT/Fraud",
          "regex": r"Sent Rs\.(?P<amount>[\d,]+\.?\d*)\s+from Kotak Bank AC X(?P<account_last4>\d{4})\s+to\s+(?P<merchant_vpa>\S+?)\s+on\s+(?P<date>[\d-]+)\.UPI Ref\s+(?P<upi_ref>\d+)",
          "type": "debit",
          "channel": "account_upi",
          "currency": "INR",
          "merchant_rule": "text between 'to ' and ' on <date>'. This is the UPI VPA (e.g., 'paytmqr5xzb99@ptys'). Extract readable name: split on '@', take prefix, strip numeric suffixes. For VPAs like 'cred.club@axisb', the merchant is 'cred.club'. For 'q511814866@ybl', merchant is unknown/generic-QR."
        },

        "ac_upi_receive": {
          "description": "UPI credit into Kotak savings account — NOT an expense.",
          "sample": "Received Rs.3804.00 in your Kotak Bank AC X2853 from 7597463941@yescred on 16-03-26.UPI Ref:644104650991.",
          "regex": r"Received Rs\.(?P<amount>[\d,]+\.?\d*)\s+in your Kotak Bank AC X(?P<account_last4>\d{4})\s+from\s+(?P<sender_vpa>\S+?)\s+on\s+(?P<date>[\d-]+)\.UPI Ref",
          "type": "credit_receive",
          "channel": "account_upi",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "ac_neft_credit": {
          "description": "NEFT salary/transfer credit — NOT an expense.",
          "sample": "Rs. 136774 credited to your Kotak Bank a/c XX2853 via NEFT from beneficiary VEDANTU INNOVATIONS PRIVATE LIMITED.",
          "regex": r"Rs\.?\s*(?P<amount>[\d,]+\.?\d*)\s+credited to your Kotak Bank a/c XX(?P<account_last4>\d{4})\s+via NEFT from beneficiary\s+(?P<sender>.+?)\.",
          "type": "credit_neft",
          "channel": "account_neft",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_statement": {
          "description": "Monthly credit card statement — informational, not a spend.",
          "sample": "Mar-26 statement for Credit Card X6886 Total Due: INR 15307.1 Min Due: INR 153.07 Due date: 12-Apr-26.",
          "regex": r"(?P<month>\w{3}-\d{2})\s+statement for Credit Card X(?P<card_last4>\d{4})\s+Total Due:\s+INR\s+(?P<total_due>[\d.]+)",
          "type": "statement",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_autopay_activated": {
          "description": "Auto-pay mandate creation — not a spend event.",
          "sample": "Auto-Pay activated on Kotak Card x6886 for ICICI Prudential Life Insurance Company Limited from 25/03/2026 for INR 3955.00.",
          "regex": r"Auto-Pay activated on Kotak Card x(?P<card_last4>\d{4})\s+for\s+(?P<merchant>.+?)\s+from\s+(?P<date>[\d/]+)\s+for\s+INR\s+(?P<amount>[\d,.]+)",
          "type": "autopay_setup",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        }
      }
    },

    "IndusInd": {
      "sender_ids": ["INDUSB", "INDUSO", "INDUSA"],
      "templates": {

        "cc_spend": {
          "description": "Credit card spend alert — online/POS. Includes timestamp in date field.",
          "sample": "INR 569.00 spent on IndusInd Card XX5138 on 04-04-2026 12:21:58 pm at PAY*WWW YESMADAM COM. Avl Lmt: INR 211,789.65. To dispute, call 18602677777/SMS BLOCK 5138 to 5676757",
          "regex": r"(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+spent on IndusInd Card XX(?P<card_last4>\d{4})\s+on\s+(?P<date>[\d-]+(?:\s+[\d:]+\s*(?:am|pm))?)\s+at\s+(?P<merchant>.+?)\.\s*Avl Lmt",
          "type": "debit",
          "channel": "credit_card",
          "merchant_rule": "text between 'at ' and the period before 'Avl Lmt'. Common prefixes to strip: 'PYU*' (PayU), 'PAY*' (PayU variant), 'PHP*' (PhonePe). E.g., 'PYU*SWIGGY FOOD' → 'SWIGGY FOOD'."
        },

        "cc_refund": {
          "description": "Refund credited to IndusInd credit card.",
          "sample": "Dear Customer, refund of INR 10.43 from Razorpay Payments BA has been credited to your IndusInd Bank Credit Card XX5138 on 22-Mar-26 and adjusted against the payment due - IndusInd Bank.",
          "regex": r"refund of\s+(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+from\s+(?P<merchant>.+?)\s+has been credited to your IndusInd Bank Credit Card XX(?P<card_last4>\d{4})\s+on\s+(?P<date>[\d-]+\w*-\d{2,4})",
          "type": "credit_refund",
          "channel": "credit_card",
          "merchant_rule": "text between 'from ' and ' has been credited'."
        },

        "cc_payment_received": {
          "description": "Bill payment towards IndusInd card — NOT a spend.",
          "sample": "Dear Customer, thank you for your Payment of INR 13,466.00 towards your IndusInd Bank Credit Card on 31/03/2026 - IndusInd Bank",
          "regex": r"Payment of\s+(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+towards your IndusInd Bank Credit Card\s+on\s+(?P<date>[\d/]+)",
          "type": "credit_payment",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_statement": {
          "description": "IndusInd monthly statement with dues.",
          "sample": "Stmt dt 14-Mar-2026: Your Credit Card xx5138 Total due INR 13,466.00 Min due INR 673.30...",
          "regex": r"Credit\s*[Cc]ard\s*(?:xx|XX)(?P<card_last4>\d{4})\s+Total due\s+INR\s+(?P<total_due>[\d,.]+)\s+Min due\s+INR\s+(?P<min_due>[\d,.]+)",
          "type": "statement",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_loan_notification": {
          "description": "Loan/interest rate change notifications on IndusInd CC — informational, NOT a spend.",
          "sample": "Dear Mohit\nThe Interest Rate on your IndusInd Bank Credit Card Loan has reduced to 16.00%\nKnow More https://inbl.in/INDUSB/MCGAvdkGxR -IndusInd Bank",
          "regex": r"Interest Rate on your IndusInd Bank Credit Card Loan",
          "type": "informational",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        }
      }
    },

    "YesBank": {
      "sender_ids": ["YESBNK"],
      "note": "No direct 'spend' alert SMS found in dataset for Yes Bank. Yes Bank appears to only send statements and payment confirmations. If spend alerts exist, they likely follow the pattern below.",
      "templates": {

        "cc_statement": {
          "description": "Monthly statement with dues.",
          "sample": "YES BANK Credit Card XX9683 MAR-26 statement: Total due INR 116.82  Min due INR 116.82 Due by 17-APR-2026.",
          "regex": r"YES BANK Credit Card XX(?P<card_last4>\d{4})\s+(?P<month>\w{3}-\d{2})\s+statement:\s+Total due\s+INR\s+(?P<total_due>[\d,.]+)\s+Min due\s+INR\s+(?P<min_due>[\d,.]+)\s+Due by\s+(?P<due_date>[\d-]+\w*-\d{4})",
          "type": "statement",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_payment_received": {
          "description": "Payment received — NOT a spend.",
          "sample": "Dear Cardmember, payment of Rs.116.82 is received towards your YES BANK Credit Card ending 9683.",
          "regex": r"payment of\s+Rs\.?(?P<amount>[\d,]+\.?\d*)\s+is received towards your YES BANK Credit Card ending\s+(?P<card_last4>\d{4})",
          "type": "credit_payment",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_spend_expected": {
          "description": "HYPOTHETICAL — pattern to try if Yes Bank spend alerts are received. Based on common Indian bank SMS conventions.",
          "regex": r"(?P<currency>INR|Rs\.?)\s*(?P<amount>[\d,]+\.?\d*)\s+(?:spent|debited)\s+(?:on|from|using)\s+YES BANK.*?Card.*?(?:XX|ending)\s*(?P<card_last4>\d{4})\s+.*?(?:at|on|for)\s+(?P<merchant>.+?)(?:\.\s*Avl|\s+on\s+\d)",
          "type": "debit",
          "channel": "credit_card",
          "status": "unverified_template"
        }
      }
    },

    "BajajFinserv": {
      "sender_ids": ["BAJAJF", "BFLFIN", "DBSBFL"],
      "critical_note": "DISAMBIGUATION REQUIRED: Bajaj Finserv sends BOTH new-spend alerts (DBS SuperCard) AND Flexi Loan operational messages (EMI, Drawdown, Part Payment, AMC). Only the DBS SuperCard 'spent' messages are real POS/online expenses. Flexi Loan Drawdowns are loan disbursements INTO your account, NOT merchant spends — they must be tagged differently or ignored for expense tracking.",
      "templates": {

        "dbs_supercard_spend": {
          "description": "REAL SPEND: Bajaj Finserv DBS Bank SuperCard purchase at merchant.",
          "sample": "INR 170 spent on Bajaj Finserv DBS Bank SuperCard **3005 on 26072023 19:21:02 at KHUSHI                 Avl limit: INR 25434.31 Not you? Call 18602676789.",
          "regex": r"(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+spent on Bajaj Finserv DBS Bank SuperCard \*\*(?P<card_last4>\d{4})\s+on\s+(?P<date>\d{8}\s+[\d:]+)\s+at\s+(?P<merchant>.+?)\s{2,}Avl limit",
          "type": "debit",
          "channel": "credit_card",
          "merchant_rule": "text between 'at ' and multiple spaces before 'Avl limit'. Note: merchant field may have trailing whitespace padding — trim aggressively."
        },

        "dbs_supercard_refund": {
          "description": "Refund to DBS SuperCard — NOT a spend.",
          "sample": "Your refund from MYNTRA DESIGN Bangalor has been credited to your Bajaj Finserv DBS Bank SuperCard **3005. Available Limit: INR27814.31",
          "regex": r"refund from\s+(?P<merchant>.+?)\s+has been credited to your Bajaj Finserv DBS Bank SuperCard \*\*(?P<card_last4>\d{4})",
          "type": "credit_refund",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "dbs_supercard_payment_due": {
          "description": "Payment due reminder — NOT a spend.",
          "sample": "Payment for your Bajaj Finserv DBS Bank SuperCard **3005 is due on 05-08-2023 Minimum Due: 1777.26",
          "regex": r"Payment for your Bajaj Finserv DBS Bank SuperCard \*\*(?P<card_last4>\d{4})\s+is due on\s+(?P<due_date>[\d-]+)",
          "type": "payment_reminder",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "flexi_loan_emi_received": {
          "description": "NOT A SPEND: Monthly EMI auto-deducted for Flexi Loan. This is a loan repayment, not a merchant expense.",
          "sample": "EMI Received! EMI Rs 7927.00 for Apr-26 towards loan no. P580PSA25677277 received.",
          "regex": r"EMI\s+(?:Received|received)!\s+EMI\s+Rs\s+(?P<amount>[\d,]+\.?\d*)\s+for\s+(?P<period>\w{3}-\d{2})\s+towards loan no\.\s+(?P<loan_id>\S+)",
          "type": "loan_emi",
          "channel": "flexi_loan",
          "action": "TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE",
          "disambiguation": "Contains 'EMI Received' — this is a scheduled loan installment deduction, NOT a new purchase."
        },

        "flexi_loan_drawdown": {
          "description": "NOT A SPEND: Loan amount disbursed to your bank account. Money coming IN from Bajaj, not going OUT to a merchant.",
          "sample": "Drawdown Rs. 97000 made on 2026-04-02 towards your loan a/c no. P580PSA25677277 processed successfully.",
          "regex": r"Drawdown\s+Rs\.?\s*(?P<amount>[\d,]+\.?\d*)\s+made on\s+(?P<date>[\d-]+)\s+towards your loan a/c no\.?\s+(?P<loan_id>\S+)\s+processed",
          "type": "loan_drawdown",
          "channel": "flexi_loan",
          "action": "TAG_AS_LOAN_DISBURSEMENT_NOT_EXPENSE",
          "disambiguation": "Contains 'Drawdown' + 'processed successfully' — this is a loan disbursement INTO your account. The corresponding UPI send from Kotak to 'bajajfinanceieplqr@icici' is the actual transfer."
        },

        "flexi_loan_part_payment": {
          "description": "NOT A SPEND: Partial loan repayment. Money going to reduce loan principal.",
          "sample": "Part Payment Rs. 97000.00 dated 02-Apr-26 successfully credited toward loan no. P580PSA25677277.",
          "regex": r"Part Payment\s+Rs\.?\s*(?P<amount>[\d,]+\.?\d*)\s+dated\s+(?P<date>[\d-]+\w*-\d{2,4})\s+successfully credited toward loan no\.?\s+(?P<loan_id>\S+)",
          "type": "loan_part_payment",
          "channel": "flexi_loan",
          "action": "TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE"
        },

        "flexi_loan_part_payment_credited": {
          "description": "NOT A SPEND: Part payment credited variant — 'Part Payment dated <date> of Rs. <amount> successfully credited for loan no.'",
          "sample": "Payment Update!\nPart Payment dated 02-Apr-2026 of Rs. 90560.0 successfully credited for loan no. P580PSA25677277 and Overdue of Rs.6440.0.",
          "regex": r"Part Payment dated\s+(?P<date>[\d-]+\w*-\d{4})\s+of\s+Rs\.?\s*(?P<amount>[\d,]+\.?\d*)\s+successfully credited for loan no\.?\s+(?P<loan_id>\S+)",
          "type": "loan_part_payment",
          "channel": "flexi_loan",
          "action": "TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE"
        },

        "flexi_loan_part_payment_received": {
          "description": "NOT A SPEND: Part payment received and pending adjustment — 'Part payment of Rs. <amount> received for loan <id>'.",
          "sample": "Payment Update!\nPart payment of Rs. 97000.0 received for loan P580PSA25677277 with txn no. 813347723 will get adjusted within 48hrs.",
          "regex": r"Part payment of\s+Rs\.?\s*(?P<amount>[\d,]+\.?\d*)\s+received for loan\s+(?P<loan_id>\S+)",
          "type": "loan_part_payment",
          "channel": "flexi_loan",
          "action": "TAG_AS_LOAN_REPAYMENT_NOT_EXPENSE"
        },

        "flexi_loan_amc": {
          "description": "NOT A SPEND but a fee: Annual maintenance charge on Flexi Loan.",
          "sample": "Annual maintenance charge of Rs. 6440 towards your Flexi Loan a/c no P580PSA25677277 for the year 2026 will be added in your principal amount.",
          "regex": r"Annual maintenance charge of\s+Rs\.?\s*(?P<amount>[\d,]+\.?\d*)\s+towards your Flexi Loan a/c no\s+(?P<loan_id>\S+)",
          "type": "loan_fee",
          "channel": "flexi_loan",
          "action": "TAG_AS_BANK_FEE"
        },

        "flexi_loan_drawdown_promo": {
          "description": "NOISE: Cashback promo on drawdown — discard.",
          "sample": "You've used 32% of your Flexi Loan. Get 1% cashback on Rs. 150000...",
          "regex": r"You've used \d+% of your Flexi Loan.*cashback",
          "type": "promotional",
          "channel": "flexi_loan",
          "action": "DISCARD"
        }
      }
    },

    "DBS": {
      "sender_ids": ["DBSBFL"],
      "note": "DBS transactions in this dataset appear exclusively as 'Bajaj Finserv DBS Bank SuperCard'. Patterns are covered under BajajFinserv section. This entry exists as a routing alias.",
      "alias_of": "BajajFinserv",
      "templates": {}
    },

    "AUBank": {
      "sender_ids": ["AUBANK"],
      "note": "No direct 'spent' alert SMS found in dataset for AU Bank. Only statement, payment, and promo messages observed.",
      "templates": {

        "cc_statement": {
          "description": "Monthly LIT Credit Card statement.",
          "sample": "Your AU LIT Credit Card XX7 Statement is here! Mar 2026 Min amt due: Rs. 0.00 Total amt due: Rs. -3,804.00 Payment due date: 07 Apr 2026",
          "regex": r"AU LIT Credit Card XX(?P<card_last4>\d{4})\s+Statement.*?Min amt due:\s+Rs\.?\s*(?P<min_due>[\d,.\-]+)\s+Total amt due:\s+Rs\.?\s*(?P<total_due>[\d,.\-]+)\s+Payment due date:\s+(?P<due_date>[\d]+\s+\w+\s+\d{4})",
          "type": "statement",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_payment_received": {
          "description": "Payment credited to AU Bank card.",
          "sample": "Thank you AU Bank Credit Cardholder! Payment of INR 3,804.00 was credited to your Card xx1847 on 16/03/2026. -AU Bank",
          "regex": r"Payment of\s+(?P<currency>INR)\s+(?P<amount>[\d,]+\.?\d*)\s+was credited to your Card\s*(?:xx|XX)(?P<card_last4>\d{4})\s+on\s+(?P<date>[\d/]+)",
          "type": "credit_payment",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_credit_balance": {
          "description": "Excess credit balance — informational.",
          "sample": "You have a Credit balance of INR -3804 on your LIT Credit Card as on 22-MAR-26.",
          "regex": r"Credit balance of\s+(?P<currency>INR)\s+(?P<amount>[\d,.\-]+)\s+on your LIT Credit Card",
          "type": "informational",
          "channel": "credit_card",
          "action": "IGNORE_FOR_EXPENSES"
        },

        "cc_spend_expected": {
          "description": "HYPOTHETICAL — pattern to try if AU Bank spend alerts are received.",
          "regex": r"(?P<currency>INR|Rs\.?)\s*(?P<amount>[\d,]+\.?\d*)\s+(?:spent|debited).*?AU.*?(?:Credit Card|LIT).*?(?:XX|xx)(?P<card_last4>\d{4}).*?at\s+(?P<merchant>.+?)(?:\.\s*Avl|$)",
          "type": "debit",
          "channel": "credit_card",
          "status": "unverified_template"
        }
      }
    },

    "AxisBank": {
      "sender_ids": ["ABORIG", "AXISBK"],
      "note": "No Axis Bank transaction SMS found in the dataset. The user has an Airtel Axis Bank Credit Card offer but no active card. Patterns below are common Axis Bank formats from industry knowledge.",
      "templates": {

        "cc_spend_expected": {
          "description": "HYPOTHETICAL — common Axis Bank CC spend format.",
          "regex": r"(?P<currency>INR|Rs\.?)\s*(?P<amount>[\d,]+\.?\d*)\s+(?:spent|debited)\s+on.*?Axis Bank.*?Card.*?(?:XX|xx|ending)\s*(?P<card_last4>\d{4}).*?(?:at|on)\s+(?P<merchant>.+?)(?:\.\s*Avl|\s*$)",
          "type": "debit",
          "channel": "credit_card",
          "status": "unverified_template"
        }
      }
    }
  },

  "merchant_cleanup_rules": {
    "description": "Post-extraction cleanup pipeline applied to all merchant strings. Run in order.",
    "steps": [
      {
        "step": 1,
        "rule": "strip_payment_gateway_prefixes",
        "prefixes_to_remove": ["PYU*", "PAY*", "PHP*", "BILLDESK*", "RAZORPAY*"],
        "regex": r"^(?:PYU\*|PAY\*|PHP\*|BILLDESK\*|RAZORPAY\*)\s*"
      },
      {
        "step": 2,
        "rule": "strip_upi_ref_prefix",
        "description": "For merchants like 'UPI-646122552601-MURUG', strip 'UPI-<digits>-' to get 'MURUG'.",
        "regex": r"^UPI-\d+-"
      },
      {
        "step": 3,
        "rule": "extract_vpa_merchant_name",
        "description": "For UPI VPAs like 'paytmqr5xzb99@ptys', extract domain hint. Known VPA suffixes: @ybl (PhonePe), @ptys/@pty/@paytm (Paytm), @axisb (Axis/CRED), @icici (ICICI), @oksbi (SBI), @ibl (IDBI), @axl (Axis). If VPA has a readable prefix like 'cred.club' or 'bharatpe' or 'swiggy', use that as merchant.",
        "known_vpa_merchants": {
          "cred.club": "CRED",
          "bharatpe": "BharatPe",
          "amazonpaylaterrepaymentshfc": "Amazon Pay Later",
          "appleservices": "Apple Services",
          "jaipurvvnl": "Jaipur VVNL",
          "loanspay": "Loan Payment"
        }
      },
      {
        "step": 4,
        "rule": "trim_and_normalize",
        "description": "Trim whitespace, collapse multiple spaces, uppercase first letter of each word."
      }
    ]
  },

  "parser_execution_order": {
    "description": "Python loop logic — process one SMS at a time, exit on first match.",
    "steps": [
      "1. Lowercase the sender address field. Check against noise_filter.sender_prefixes_to_ignore. If match → DISCARD.",
      "2. Check address suffix: if ends with '-P' → DISCARD (promotional). If ends with '-T' → check for OTP keywords → DISCARD if found.",
      "3. Scan body against noise_filter.keywords_case_insensitive. If ANY keyword found → DISCARD.",
      "4. Identify bank from sender_id substring (e.g., 'KOTAKB' in 'AX-KOTAKB-S').",
      "5. Iterate through that bank's templates in order. Apply regex. On FIRST match → extract named groups → apply merchant_cleanup_rules → emit structured transaction object.",
      "6. If template has action = 'IGNORE_FOR_EXPENSES', tag but do not count as expense.",
      "7. If no bank/template matches → log as 'unclassified' for review."
    ]
  },

  "output_transaction_schema": {
    "description": "Shape of each parsed transaction object emitted by the parser.",
    "fields": {
      "bank": "string — e.g., 'ICICI', 'Kotak', 'IndusInd'",
      "type": "enum — 'debit' | 'credit_refund' | 'credit_payment' | 'loan_emi' | 'loan_drawdown' | 'statement' | 'informational'",
      "channel": "enum — 'credit_card' | 'credit_card_upi' | 'credit_card_autopay' | 'account_upi' | 'account_neft' | 'flexi_loan'",
      "amount": "float — parsed from regex, commas removed",
      "currency": "string — 'INR', 'USD', etc. Default 'INR' if 'Rs' used.",
      "merchant": "string — cleaned merchant name after cleanup pipeline",
      "merchant_raw": "string — original extracted text before cleanup",
      "card_last4": "string | null — last 4 digits of card",
      "account_last4": "string | null — last 4 digits of bank account",
      "date": "string — raw date as extracted, to be parsed by date normalizer",
      "upi_ref": "string | null — UPI reference number if available",
      "loan_id": "string | null — Bajaj Finserv loan account number if applicable",
      "is_expense": "boolean — true only if type='debit'. False for refunds, payments, loan ops, statements.",
      "sms_row_id": "int — original row number from SMS dump for audit trail",
      "template_matched": "string — key like 'ICICI.cc_spend_inr' for debugging"
    }
  }
}
