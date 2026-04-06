import re
import json
import sys
from pathlib import Path

try:
    from patterns import RULES  # when run directly: python src/parser/engine.py
except ImportError:
    from src.parser.patterns import RULES  # when imported as a module


# ---------------------------------------------------------------------------
# ADB row parser
# ---------------------------------------------------------------------------

_ADB_ROW_RE = re.compile(
    r'Row:\s*(\d+)\s+address=([^,]+),\s*date=(\d+),\s*body=(.*)',
    re.DOTALL,
)


def parse_adb_row(line: str) -> dict | None:
    """Parse one line from an ADB SMS dump into {row_id, address, date_ms, body}."""
    m = _ADB_ROW_RE.match(line.strip())
    if not m:
        return None
    return {
        "row_id":   int(m.group(1)),
        "address":  m.group(2).strip(),
        "date_ms":  m.group(3),
        "body":     m.group(4).strip(),
    }


# ---------------------------------------------------------------------------
# Main parser class
# ---------------------------------------------------------------------------

class SMSParser:

    def __init__(self, rules: dict = None):
        self._rules = rules or RULES
        nf = self._rules["noise_filter"]

        # Pre-compile noise data for speed
        self._noise_keywords = [kw.lower() for kw in nf["keywords_case_insensitive"]]
        self._noise_prefixes = [p.upper() for p in nf["sender_prefixes_to_ignore"]]
        self._banks = self._rules["banks"]
        self._cleanup_steps = self._rules["merchant_cleanup_rules"]["steps"]

        # Pre-compile every bank template regex
        self._compiled: dict[str, list[tuple[str, dict, re.Pattern]]] = {}
        for bank_name, bank_data in self._banks.items():
            if bank_data.get("alias_of"):
                continue
            entries = []
            for tpl_key, tpl in bank_data.get("templates", {}).items():
                pattern = tpl.get("regex")
                if not pattern:
                    continue
                try:
                    entries.append((tpl_key, tpl, re.compile(pattern, re.IGNORECASE | re.DOTALL)))
                except re.error as e:
                    # Bad regex in schema — skip with a warning
                    print(f"[WARN] Bad regex in {bank_name}.{tpl_key}: {e}", file=sys.stderr)
            self._compiled[bank_name] = entries

    # ------------------------------------------------------------------
    # Step 1-3: Noise filter
    # ------------------------------------------------------------------

    def _is_noise(self, address: str, body: str) -> tuple[bool, str | None]:
        addr_upper = address.upper()

        # Strip leading carrier code (e.g. "AD-", "AX-", "VM-", "TM-")
        sender_core = re.sub(r'^[A-Z]{2}-', '', addr_upper)

        # Step 1 — sender prefix block-list
        for prefix in self._noise_prefixes:
            if sender_core.startswith(prefix):
                return True, f"sender_prefix:{prefix}"

        # Step 2 — address suffix rules
        if addr_upper.endswith('-P'):
            return True, "suffix:-P (promotional)"

        body_lower = body.lower()
        if addr_upper.endswith('-T'):
            otp_signals = ['otp', 'one-time password', 'one time password',
                           'is the otp', 'otps are secret']
            if any(sig in body_lower for sig in otp_signals):
                return True, "suffix:-T with OTP signal"

        # Step 3 — body keyword scan
        for kw in self._noise_keywords:
            if kw in body_lower:
                return True, f"keyword:{kw}"

        return False, None

    # ------------------------------------------------------------------
    # Step 4: Bank identification
    # ------------------------------------------------------------------

    def _identify_bank(self, address: str) -> str | None:
        addr_upper = address.upper()
        for bank_name, bank_data in self._banks.items():
            if bank_data.get("alias_of"):
                continue
            for sender_id in bank_data.get("sender_ids", []):
                if sender_id.upper() in addr_upper:
                    return bank_name
        return None

    # ------------------------------------------------------------------
    # Merchant cleanup pipeline
    # ------------------------------------------------------------------

    def _clean_merchant(self, raw: str) -> str:
        merchant = raw.strip()

        for step in self._cleanup_steps:
            rule = step.get("rule")

            if rule == "strip_payment_gateway_prefixes":
                merchant = re.sub(step["regex"], "", merchant, flags=re.IGNORECASE)

            elif rule == "strip_upi_ref_prefix":
                merchant = re.sub(step["regex"], "", merchant, flags=re.IGNORECASE)

            elif rule == "extract_vpa_merchant_name":
                known: dict = step.get("known_vpa_merchants", {})
                matched = False
                for vpa_prefix, clean_name in known.items():
                    if merchant.lower().startswith(vpa_prefix.lower()):
                        merchant = clean_name
                        matched = True
                        break
                if not matched and "@" in merchant:
                    prefix = merchant.split("@")[0]
                    prefix = re.sub(r'\d+$', '', prefix).strip('._-')
                    if prefix:
                        merchant = prefix

            elif rule == "trim_and_normalize":
                merchant = " ".join(merchant.split())
                merchant = merchant.title()

        return merchant

    # ------------------------------------------------------------------
    # Step 5: Template matching
    # ------------------------------------------------------------------

    def _match_template(self, bank_name: str, body: str, row_id: int) -> dict | None:
        bank_data = self._banks[bank_name]

        # Resolve alias (e.g. DBS → BajajFinserv)
        if bank_data.get("alias_of"):
            bank_name = bank_data["alias_of"]

        for tpl_key, tpl, compiled_re in self._compiled.get(bank_name, []):
            m = compiled_re.search(body)
            if not m:
                continue

            groups = m.groupdict()
            merchant_raw = groups.get("merchant") or groups.get("merchant_vpa") or ""
            merchant = self._clean_merchant(merchant_raw) if merchant_raw else ""

            amount_str = (groups.get("amount") or "").replace(",", "")
            try:
                amount = float(amount_str) if amount_str else None
            except ValueError:
                amount = None

            return {
                "bank":             bank_name,
                "type":             tpl.get("type"),
                "channel":          tpl.get("channel"),
                "amount":           amount,
                "currency":         groups.get("currency") or tpl.get("currency", "INR"),
                "merchant":         merchant,
                "merchant_raw":     merchant_raw,
                "card_last4":       groups.get("card_last4"),
                "account_last4":    groups.get("account_last4"),
                "date":             groups.get("date"),
                "upi_ref":          groups.get("upi_ref"),
                "loan_id":          groups.get("loan_id"),
                "is_expense":       tpl.get("type") == "debit",
                "action":           tpl.get("action"),
                "sms_row_id":       row_id,
                "template_matched": f"{bank_name}.{tpl_key}",
            }

        return None

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def process_sms(self, row_id: int, address: str, body: str) -> dict:
        """
        Process one SMS. Returns a result dict with keys:
          status : 'discarded' | 'ignored' | 'expense' | 'non_expense' | 'unclassified'
          transaction : dict  (present when status is not 'discarded'/'unclassified')
          reason  : str       (present when status is 'discarded' or 'unclassified')
        """
        # Steps 1-3: noise gate
        noisy, reason = self._is_noise(address, body)
        if noisy:
            return {"status": "discarded", "reason": reason, "sms_row_id": row_id}

        # Step 4: bank identification
        bank = self._identify_bank(address)
        if not bank:
            return {
                "status":     "unclassified",
                "reason":     "no_bank_match",
                "address":    address,
                "sms_row_id": row_id,
            }

        # Step 5: template matching
        tx = self._match_template(bank, body, row_id)
        if not tx:
            return {
                "status":     "unclassified",
                "reason":     f"no_template_match:{bank}",
                "address":    address,
                "sms_row_id": row_id,
            }

        # Step 6: action handling
        action = tx.get("action") or ""
        if action == "DISCARD":
            return {"status": "discarded", "reason": "template_action:DISCARD", "sms_row_id": row_id}

        if action.startswith("IGNORE"):
            return {"status": "ignored", "transaction": tx, "sms_row_id": row_id}

        status = "expense" if tx["is_expense"] else "non_expense"
        return {"status": status, "transaction": tx, "sms_row_id": row_id}

    def process_file(self, path: str | Path, limit: int = None) -> list[dict]:
        """Read an ADB SMS dump file and process up to *limit* rows.

        Handles multi-line bodies: continuation lines (those not starting with
        'Row:') are appended to the previous row's body before parsing.
        """
        results = []
        pending: str | None = None

        def _flush(raw: str) -> bool:
            """Parse and process one accumulated raw record. Returns True if limit hit."""
            row = parse_adb_row(raw)
            if row:
                results.append(self.process_sms(row["row_id"], row["address"], row["body"]))
            return limit is not None and len(results) >= limit

        with open(path, encoding="utf-8") as fh:
            for line in fh:
                if line.strip().startswith("Row:"):
                    if pending is not None:
                        if _flush(pending):
                            return results
                    pending = line
                elif pending is not None:
                    pending += line  # continuation: append to current body

        if pending is not None and (limit is None or len(results) < limit):
            _flush(pending)

        return results


# ---------------------------------------------------------------------------
# Quick smoke-test: run against first 10 rows of all_sms.txt
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    sms_path = Path(__file__).parent.parent.parent / "all_sms.txt"

    if not sms_path.exists():
        print(f"[ERROR] File not found: {sms_path}", file=sys.stderr)
        sys.exit(1)

    parser = SMSParser()
    results = parser.process_file(sms_path, limit=50)

    print(f"=== Results for first {len(results)} rows ===\n")
    for r in results:
        print(json.dumps(r, indent=2, ensure_ascii=False))
        print()
