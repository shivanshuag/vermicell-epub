// What a picture's credit reads like, for the stages that meet one (W-1775, W-1852, W-2206).

/** W-1775: what opens a credit: a word for a picture and a colon or "by", or a copyright sign. */
export const CREDIT_LEAD =
  /^(?:©|\(c\)\s|(?:photo(?:graph)?|foto(?:graf[ií]a|grafie)?|fotografia|bild(?:er)?|image|imagen|immagine|illustration|picture|credit|cr[ée]dit(?:o|os)?)s?(?:\s[^:]{1,40})?\s?:|(?:photo(?:graph)?|image|illustration|picture)s?\sby\s)/iu;

/**
 * W-1852: a credit in any language by its shape: a word or two, a colon and a name, with no figure
 * or address in it.
 */
export const CREDIT_SHAPE = /^\p{L}[\p{L}\p{M}\s/&+,-]{1,40}:\s?\p{L}[^\d@]*$/u;
/** W-1852: an address, a year or a number, which no credit has. */
export const ADDRESS = /https?:|www\.|\d{4}|\d[.,/:]\d|@/iu;
