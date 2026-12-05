// W-1122: words the EPUB writes itself, in the book's language.

/** The English fallback (W-87). */
export const NAV_TITLE = "Contents";

/**
 * W-1122 (new in WP-BE): the word "Contents" in the book's language, for a contents heading the
 * book does not print and for the navigation document. Only for languages in a script other
 * than Latin; any other language keeps the English word.
 */
const CONTENTS_LABELS: Record<string, string> = {
  zh: "目录",
  "zh-hant": "目錄",
  ja: "目次",
  ko: "차례",
  th: "สารบัญ",
  ar: "المحتويات",
  fa: "فهرست",
  ur: "فہرست",
  he: "תוכן עניינים",
  iw: "תוכן עניינים",
  hi: "विषय सूची",
  mr: "अनुक्रमणिका",
  ne: "विषय सूची",
  bn: "সূচিপত্র",
  ta: "பொருளடக்கம்",
  ru: "Содержание",
  uk: "Зміст",
  be: "Змест",
  bg: "Съдържание",
  sr: "Садржај",
  mk: "Содржина",
  el: "Περιεχόμενα",
};

export function contentsLabel(language: string | undefined): string {
  return labelFor(CONTENTS_LABELS, language) ?? NAV_TITLE;
}

/** W-1122: the heading over the notes the book gathers at its end (W-75), in its language. */
const NOTES_LABELS: Record<string, string> = {
  zh: "注释",
  "zh-hant": "註釋",
  ja: "注",
  ko: "주",
  th: "หมายเหตุ",
  ar: "الحواشي",
  fa: "یادداشت‌ها",
  ur: "حواشی",
  he: "הערות",
  iw: "הערות",
  hi: "टिप्पणियाँ",
  mr: "टिपा",
  ne: "टिप्पणीहरू",
  bn: "টীকা",
  ta: "குறிப்புகள்",
  ru: "Примечания",
  uk: "Примітки",
  be: "Заўвагі",
  bg: "Бележки",
  sr: "Напомене",
  mk: "Белешки",
  el: "Σημειώσεις",
};

export function notesLabel(language: string | undefined): string {
  return labelFor(NOTES_LABELS, language) ?? "Notes";
}

function labelFor(
  labels: Record<string, string>,
  language: string | undefined,
): string | undefined {
  const tag = (language ?? "").toLowerCase();
  const primary = tag.split(/[-_]/)[0] ?? "";
  if (primary === "zh" && /[-_](hant|tw|hk|mo)(?![a-z])/.test(tag)) return labels["zh-hant"];
  return labels[primary];
}
