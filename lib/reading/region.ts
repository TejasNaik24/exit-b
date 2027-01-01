// Google allows the free Gemini API only for apps that aren't offered in the European Economic Area, Switzerland
// or the United Kingdom.
const CLOSED = new Set(
  (
    "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE " + // the EU
    "AX GF GP MF MQ RE YT " + // parts of the EU with a code of their own
    "IS LI NO CH GB"
  ).split(" "),
);

/** False where live reading isn't allowed. Vercel adds the country. Without it, as on this computer, reading is allowed. */
export function canRead(headers: Headers): boolean {
  return !CLOSED.has((headers.get("x-vercel-ip-country") ?? "").toUpperCase());
}
