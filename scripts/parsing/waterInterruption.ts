const LEADING_MARK = /^[\s\-–—•]+/;
const STREET_NOISE = /^(?:у\s+|део\s+|делу\s+|дела\s+)+/i;
const STREET_PREFIX = /^(?:улицама|улици|улиц[аеиу]|ул\.?|насељима|насељу)\s*:?\s+/i;
const NOT_A_STREET =
  /без\s+вод|водоснабдев|потрошач|корисни|стрпљењ|радниц|трајањ|могућнош|околних\s+улица$/i;
const MAX_STREET_LENGTH = 95;

export function splitStreetList(text: string): string[] {
  return text
    .split(/,|\sи\s|\n|•|;/)
    .map((part) => part.replace(LEADING_MARK, '').replace(STREET_NOISE, '').replace(STREET_PREFIX, ''))
    .map((part) => part.replace(/[.,;]+$/, '').trim())
    .filter(
      (part) =>
        part.length > 2 && part.length <= MAX_STREET_LENGTH && !NOT_A_STREET.test(part)
    );
}
