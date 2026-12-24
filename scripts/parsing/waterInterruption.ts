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

// What stands inside brackets describes the place before them ("Горњи део Видовданске (од
// Романијске и Пикасове до краја)"), "Ћирила и Методија" is one street, and "и пратеће улице"
// says nothing without the street it follows; "Глуваћи 1 и 2" goes on after the "и".
const BETWEEN_PLACES =
  /(?:[,;](?!\s*(?:односно|као\s+и|све\s+до))|(?<!као)\s+и\s+(?!Методиј|пратећ|околн|\d))(?![^(]*\))/iu;
// "Велика и Мала Врбница" are two villages, and neither is called "Велика".
const SIZE = 'Велик[аио]|Мал[аио]|Горњ[аие]|Доњ[аие]';
const SHARED_NAME = new RegExp(`(${SIZE})\\s+и\\s+(${SIZE})\\s+(\\p{Lu}\\p{L}+)`, 'gu');

/** The places of a list, each with the stretch or the part of it the utility gave. */
export function placesListed(text: string): string[] {
  return text
    .replace(SHARED_NAME, '$1 $3, $2 $3')
    .split(BETWEEN_PLACES)
    .map((place) => place.replace(LEADING_MARK, '').replace(/[.,;:\s]+$/, '').trim())
    .filter(Boolean);
}
