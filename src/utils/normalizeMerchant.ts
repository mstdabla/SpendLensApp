// ─────────────────────────────────────────────────────────────────────────────
// normalizeMerchant.ts  —  SpendLens
// Maps raw merchant strings (from parser or AI) to canonical brand names.
// Add new entries to MERCHANT_RULES as needed — order matters, first match wins.
// ─────────────────────────────────────────────────────────────────────────────

interface MerchantRule {
  pattern: RegExp;
  canonical: string;
}

const MERCHANT_RULES: MerchantRule[] = [
  // ── Grocery / Quick Commerce ──────────────────────────────────────────────
  { pattern: /blink\s*it|blinkit|grofer/i,           canonical: 'Blinkit'        },
  { pattern: /swiggy|instamart/i,                     canonical: 'Swiggy'         },
  { pattern: /zepto/i,                                canonical: 'Zepto'          },
  { pattern: /big\s*basket|bigbasket/i,               canonical: 'BigBasket'      },
  { pattern: /dunzo/i,                                canonical: 'Dunzo'          },
  { pattern: /jiomart/i,                              canonical: 'JioMart'        },

  // ── Food Delivery ─────────────────────────────────────────────────────────
  { pattern: /zomato/i,                               canonical: 'Zomato'         },
  { pattern: /domino/i,                               canonical: "Domino's"       },
  { pattern: /mcdonald|mcdonalds|mcd\b/i,             canonical: "McDonald's"     },
  { pattern: /kfc/i,                                  canonical: 'KFC'            },
  { pattern: /burger\s*king/i,                        canonical: 'Burger King'    },
  { pattern: /pizza\s*hut/i,                          canonical: 'Pizza Hut'      },
  { pattern: /starbucks/i,                            canonical: 'Starbucks'      },

  // ── E-Commerce ────────────────────────────────────────────────────────────
  { pattern: /amazon/i,                               canonical: 'Amazon'         },
  { pattern: /flipkart/i,                             canonical: 'Flipkart'       },
  { pattern: /myntra/i,                               canonical: 'Myntra'         },
  { pattern: /meesho/i,                               canonical: 'Meesho'         },
  { pattern: /nykaa/i,                                canonical: 'Nykaa'          },
  { pattern: /ajio/i,                                 canonical: 'Ajio'           },
  { pattern: /tata\s*cliq|tatacliq/i,                 canonical: 'Tata CLiQ'      },
  { pattern: /snapdeal/i,                             canonical: 'Snapdeal'       },

  // ── Ride / Travel ─────────────────────────────────────────────────────────
  { pattern: /\bola\b/i,                              canonical: 'Ola'            },
  { pattern: /uber/i,                                 canonical: 'Uber'           },
  { pattern: /rapido/i,                               canonical: 'Rapido'         },
  { pattern: /irctc/i,                                canonical: 'IRCTC'          },
  { pattern: /make\s*my\s*trip|makemytrip/i,          canonical: 'MakeMyTrip'     },
  { pattern: /goibibo/i,                              canonical: 'Goibibo'        },
  { pattern: /ixigo/i,                                canonical: 'Ixigo'          },
  { pattern: /cleartrip/i,                            canonical: 'Cleartrip'      },

  // ── Streaming / Entertainment ─────────────────────────────────────────────
  { pattern: /netflix/i,                              canonical: 'Netflix'        },
  { pattern: /spotify/i,                              canonical: 'Spotify'        },
  { pattern: /prime\s*video|amazon\s*prime/i,         canonical: 'Amazon Prime'   },
  { pattern: /hotstar|disney/i,                       canonical: 'Disney+ Hotstar'},
  { pattern: /youtube\s*premium/i,                    canonical: 'YouTube Premium' },
  { pattern: /jio\s*cinema|jiocinema/i,               canonical: 'JioCinema'      },
  { pattern: /sony\s*liv|sonyliv/i,                   canonical: 'SonyLIV'        },
  { pattern: /zee5/i,                                 canonical: 'ZEE5'           },
  { pattern: /apple/i,                                canonical: 'Apple'          },

  // ── Payments / Wallets ────────────────────────────────────────────────────
  { pattern: /paytm/i,                                canonical: 'Paytm'          },
  { pattern: /phonepe|phone\s*pe/i,                   canonical: 'PhonePe'        },
  { pattern: /gpay|google\s*pay/i,                    canonical: 'Google Pay'     },
  { pattern: /cred\b/i,                               canonical: 'CRED'           },
  { pattern: /mobikwik/i,                             canonical: 'MobiKwik'       },

  // ── Fuel ─────────────────────────────────────────────────────────────────
  { pattern: /indian\s*oil|iocl/i,                    canonical: 'Indian Oil'     },
  { pattern: /bharat\s*petro|bpcl/i,                  canonical: 'BPCL'           },
  { pattern: /hpcl|hindustan\s*petro/i,               canonical: 'HPCL'           },
  { pattern: /shell/i,                                canonical: 'Shell'          },

  // ── Utilities / Bills ─────────────────────────────────────────────────────
  { pattern: /airtel/i,                               canonical: 'Airtel'         },
  { pattern: /jio\b/i,                                canonical: 'Jio'            },
  { pattern: /vi\b|vodafone|idea/i,                   canonical: 'Vi'             },
  { pattern: /bsnl/i,                                 canonical: 'BSNL'           },
  { pattern: /tata\s*power/i,                         canonical: 'Tata Power'     },
  { pattern: /adani\s*(elec|gas)/i,                   canonical: 'Adani'          },

  // ── Health ────────────────────────────────────────────────────────────────
  { pattern: /pharmeasy/i,                            canonical: 'PharmEasy'      },
  { pattern: /netmeds/i,                              canonical: 'Netmeds'        },
  { pattern: /1mg|tata\s*1mg/i,                       canonical: 'Tata 1mg'       },
  { pattern: /apollo/i,                               canonical: 'Apollo'         },
];

/**
 * Returns the canonical brand name if a rule matches, otherwise returns
 * the original string cleaned up (trimmed, title-cased).
 */
export function normalizeMerchant(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  for (const rule of MERCHANT_RULES) {
    if (rule.pattern.test(trimmed)) return rule.canonical;
  }
  // No rule matched — return as-is (already cleaned by the parser)
  return trimmed;
}
