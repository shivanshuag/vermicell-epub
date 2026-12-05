// W-100 language detection from body text: the script first, then stop-word shares within Latin
// and Cyrillic. The stop-word lists are our own short lists of very common words.

import { LANG_MIN_MARGIN, LANG_MIN_STOPWORD_FRACTION, LANG_SAMPLE_WORDS } from "../constants.ts";

const LISTS: Record<string, string> = {
  en: "the of and to a in is it that was he for on are as with his they i at be this have from or one had by but not what all were we when your can said there an which she do their if will up other about out many then them these so some her would make like him into has two more no way could my than been who its now did get come made may over also after only me our just any most very where you through back much before should those",
  fr: "le la les de des du un une et est en que qui dans pour pas sur au aux avec ce cette il elle ils elles nous vous je on ne se sa son ses mais ou par plus tout comme leur être avoir fait bien sans été dont lui y mon ma mes même aussi deux très peu ces quand si avait était sont",
  de: "der die das und ist in zu den von mit sich des auf für nicht ein eine einer eines dem im es auch als an er sie wir ihr ich so dass wie aber nach bei aus um oder noch wenn nur war sind hat wird werden kann über man durch einen vor zum zur doch schon mehr hatte wurde",
  es: "el la los las de del y en que un una es por con no para se lo como más pero sus su al le ya o este esta fue ha sí porque muy sin sobre también me hasta hay donde quien desde todo nos durante uno ni contra ese eso había era son entre cuando él ella",
  it: "il lo la i gli le di da in con su per tra fra un una uno e è che non si come ma anche del della dei delle nel nella al alla più sono questo questa era ha gli ci mi ti suo sua loro se perché quando molto tutto dove essere fatto ancora già poi",
  pt: "o a os as de do da dos das em no na nos nas um uma e é que não se por para com mais como mas ao aos seu sua ele ela foi há também já muito ou quando isso este esta pelo pela eu me era são está tem seus suas entre depois sem mesmo",
  nl: "de het een en van in is dat op te zijn met voor niet aan er die maar om ook als dan bij of uit nog wel naar heeft hij ze zij wat door over tot was worden wordt kan al ik je we hun haar meer geen zo deze dit toen werd had",
  sv: "och i att det som en på är av för med till den har de inte om ett han var men så vi kan man när från sig hon nu ska ut vid efter jag du detta eller under också mycket dem hade blev bara än hans sin där upp alla",
  da: "og i at det er en til på af for med som den de ikke har han var der et men så vi kan om fra sig hun nu skal ud efter jeg du eller også meget dem havde blev kun end hans sin hvor op alle når være mig",
  nb: "og i å det er en til på av for med som den de ikke har han var der et men så vi kan om fra seg hun nå skal ut etter jeg du eller også mye dem hadde ble bare enn hans sin hvor opp alle når være meg ikkje",
  fi: "ja on ei se että hän oli ovat mutta kun tai niin kuin myös jo vain sen hänen ole olla mitä joka tämä tai sitten nyt vielä minä sinä me te he siitä ollut kanssa koska jos mukaan mikä kaikki",
  pl: "i w nie na się z do to że jest jak a o co ale po tak od za jego jej by już tylko dla są przez czy go tym mi może ten ta było był być bardzo jeszcze także które który która gdy kiedy oraz",
  cs: "a v se na je že to s z do o i jako by ale jsem jsou pro k po tak jeho její který která které od už jen až být byl bylo když jak co ve za tom také není mezi před při",
  ro: "și în de la a cu pe că nu se este un o din care pentru mai sau ce au fost lui ei el ea sunt dar ca acest această mult fi foarte prin după doar când",
  hu: "a az és hogy nem is egy meg de csak volt van már még ha mint el ki be fel azt ez ezt mi most mert vagy minden lesz neki itt ott után sem pedig akkor",
  tr: "ve bir bu da de için ile ne çok o gibi daha sonra kadar ama en mi var olan olarak her ben sen biz onun şey değil diye yok ki ise bunu şu",
  ru: "и в не на я что он с как а то это все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе под",
  uk: "і в не на я що він з як а то це все вона так його але та ти до у же ви за би по тільки її мені було ось від мене ще ні о із йому тепер коли навіть ну або бути був нього вас там потім себе нічого їй може вони тут де є треба ній для ми тебе їх чим була сам без також під",
};

const STOPWORDS: Record<string, Set<string>> = Object.fromEntries(
  Object.entries(LISTS).map(([lang, words]) => [lang, new Set(words.split(" "))]),
);

const LATIN = Object.keys(LISTS).filter((l) => l !== "ru" && l !== "uk");
const CYRILLIC = ["ru", "uk"];

export interface LanguageResult {
  /** The detected primary language, or undefined when inconclusive. */
  language?: string;
  script: string;
  /** Stop-word shares by candidate, for the report (W-111). */
  scores: Record<string, number>;
}

const SCRIPTS: Array<[string, RegExp, string | undefined]> = [
  ["latin", /\p{Script=Latin}/u, undefined],
  ["cyrillic", /\p{Script=Cyrillic}/u, undefined],
  ["greek", /\p{Script=Greek}/u, "el"],
  ["hebrew", /\p{Script=Hebrew}/u, "he"],
  ["arabic", /\p{Script=Arabic}/u, "ar"],
  ["devanagari", /\p{Script=Devanagari}/u, "hi"],
  // W-145 (WP-L2): the other Indic scripts of the profiles (src/script/).
  ["bengali", /\p{Script=Bengali}/u, "bn"],
  ["tamil", /\p{Script=Tamil}/u, "ta"],
  ["thai", /\p{Script=Thai}/u, "th"],
  ["hangul", /\p{Script=Hangul}/u, "ko"],
  ["kana", /[\p{Script=Hiragana}\p{Script=Katakana}]/u, "ja"],
  ["han", /\p{Script=Han}/u, "zh"],
];

/** W-100 step 2: `text` is body text (front matter and notes already skipped). */
export function detectLanguage(text: string): LanguageResult {
  const counts = new Map<string, number>();
  for (const ch of text) {
    for (const [name, re] of SCRIPTS) {
      if (re.test(ch)) {
        counts.set(name, (counts.get(name) ?? 0) + 1);
        break;
      }
    }
  }
  let script = "none";
  let top = 0;
  for (const [name, n] of counts) {
    if (n > top) {
      top = n;
      script = name;
    }
  }
  // Han with any real share of kana is Japanese.
  if (script === "han" && (counts.get("kana") ?? 0) > 0.05 * top) script = "kana";
  const fixed = SCRIPTS.find(([name]) => name === script)?.[2];
  if (fixed) return { language: fixed, script, scores: {} };
  const candidates = script === "latin" ? LATIN : script === "cyrillic" ? CYRILLIC : [];
  if (!candidates.length) return { script, scores: {} };

  const tokens = (text.toLowerCase().match(/[\p{L}']+/gu) ?? [])
    .slice(0, LANG_SAMPLE_WORDS)
    .map((t) => t.replace(/^'+|'+$/g, ""));
  const scores: Record<string, number> = {};
  if (!tokens.length) return { script, scores };
  for (const lang of candidates) {
    const set = STOPWORDS[lang] as Set<string>;
    let hits = 0;
    for (const t of tokens) if (set.has(t)) hits++;
    scores[lang] = Math.round((hits / tokens.length) * 1000) / 1000;
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [best, runner] = ranked;
  if (!best) return { script, scores };
  if (best[1] < LANG_MIN_STOPWORD_FRACTION) return { script, scores };
  if (!runner || runner[1] === 0 || best[1] >= LANG_MIN_MARGIN * runner[1])
    return { language: best[0], script, scores };
  // Close relatives (Danish and Norwegian) share most common words: break the tie on the
  // words only one of the two lists has (our reading of "may break ties").
  const a = STOPWORDS[best[0]] as Set<string>;
  const b = STOPWORDS[runner[0]] as Set<string>;
  let onlyA = 0;
  let onlyB = 0;
  for (const t of tokens) {
    if (a.has(t) && !b.has(t)) onlyA++;
    else if (b.has(t) && !a.has(t)) onlyB++;
  }
  if (onlyA > 0 && onlyA >= LANG_MIN_MARGIN * onlyB) return { language: best[0], script, scores };
  if (onlyB > 0 && onlyB >= LANG_MIN_MARGIN * onlyA) return { language: runner[0], script, scores };
  return { script, scores };
}
