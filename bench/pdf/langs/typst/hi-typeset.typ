// प्रेमचंद की तीन कहानियाँ (Premchand, three stories). Text: Hindi Wikisource (सप्तसरोज 1917,
// मानसरोवर १), public domain. Typeset with Typst for a converter test corpus. Page
// numbers: Devanagari numerals up to page 12, Western digits after; the footnotes are editorial.
#import "book.typ": *
#book(json("body.json"), font: ("Noto Serif Devanagari",), size: 11pt, lang: "hi",
  indent: 1.5em, leading: 0.85em,
  num-fmt: n => if n <= 12 { deva(n) } else { str(n) },
  title-page: [पाठ हिन्दी विकिस्रोत से (सार्वजनिक क्षेत्र)। परीक्षण के लिए Typst में टाइपसेट।])
