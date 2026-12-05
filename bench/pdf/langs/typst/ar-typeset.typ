// جبران خليل جبران، الأجنحة المتكسرة (1912)، الفصول الأولى. Text: Arabic Wikisource, public
// domain. Right-to-left, typeset with Typst for a converter test corpus; page numbers in
// Arabic-Indic digits.
#import "book.typ": *
#book(json("body.json"), font: ("Noto Naskh Arabic",), size: 12pt, lang: "ar", dir: rtl,
  indent: 1.5em, leading: 0.9em, num-fmt: n => arab(n),
  title-page: [النص من ويكي مصدر (ملك عام). صُفّ بـ Typst لمجموعة اختبار.])
