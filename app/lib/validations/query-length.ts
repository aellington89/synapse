/**
 * The shortest and longest query sent, counted in code points after the trim, not in UTF-16
 * code units, so an emoji of one code point counts once and isn't sent alone. One built from
 * several, such as a flag, counts each. They're apart from metadata.ts's schemas so the search
 * field can count with them too without bringing zod into the browser.
 */
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 200;
