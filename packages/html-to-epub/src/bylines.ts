// Names read from a byline: the page's label before them, a date or a bio after them.

/** Words that only introduce the author's name, as the first words of a byline or a line of it. */
const BY =
  /^(?:(?:(?:text|words|story|recipe|photos?|written|posted|published|reported)\s+)?by|von|par|por|โดย|über den autor|über die autorin|about the author)(?=[\s:：]|$)[\s:：]*/iu;
/** The same in languages where the word, with a capital, is also a name ("Di Wu"). */
const BY_SMALL = /^(?:di|af|av|door|od|przez)\s+(?=\p{Lu})/u;
/** A label that ends in a colon ("Autor:", "作者："), without digits. */
const LABEL = /^[^\d:：|,]{1,30}[:：]\s*/u;
const MONTH_WORD =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
/** A date with its month in words before a name: "Dec 22 - ". */
const DATE_BEFORE = new RegExp(
  `^(?:${MONTH_WORD}\\s+\\d{1,2}|\\d{1,2}\\s+${MONTH_WORD})(?:,?\\s+\\d{4})?\\s*[-–—·•|]\\s*`,
  "iu",
);
/** And after it: " on November 20, 2026", " 16 Dec 2025". */
const DATE_AFTER = new RegExp(
  `\\s+(?:on\\s+)?(?:${MONTH_WORD}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH_WORD}\\s+\\d{4})(?:\\s.*)?$`,
  "iu",
);
/** A clock time, or a date in figures: no part of a name. */
const WHEN = /\d{1,2}:\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}/;
/** A date that is the whole line. */
const ONLY_DATE = new RegExp(
  `^(?:on\\s+)?(?:${MONTH_WORD}\\s+\\d{1,2}|\\d{1,2}\\.?\\s+\\p{L}+)?,?\\s*\\d{4}$`,
  "iu",
);

/**
 * The names in a byline read whole from its box (W-1985): a label before the name ("By:",
 * "Autorin:", "โดย"), a date before or after it, and what follows it on lines of its own (a role, a
 * date, a department) are not the name. Lines that carry no digit, label or separator stay,
 * since they may be more names. "" when nothing but labels and dates is left.
 */
export function bareByline(line: string): string {
  const kept: string[] = [];
  for (const raw of line.split(/\n+/)) {
    let t = raw.replace(/\s+/g, " ").trim();
    if (!t) continue;
    for (let before = ""; before !== t; ) {
      before = t;
      t = t.replace(BY, "").replace(BY_SMALL, "").replace(DATE_BEFORE, "");
      if (!kept.length) t = t.replace(LABEL, "");
    }
    // Before a name, a line of labels and dates is passed over; after it, one ends the names.
    const whole = t;
    t = t.replace(DATE_AFTER, "").trim();
    if (!/\p{L}/u.test(t) || WHEN.test(t) || ONLY_DATE.test(t)) {
      if (kept.length) break;
      continue;
    }
    if (kept.length && (/[\d:：|·•]/.test(whole) || /^[^\p{L}]/u.test(whole))) break;
    kept.push(t);
    if (t !== whole) break;
  }
  return kept.join(" ");
}
