// 鲁迅《呐喊》选五篇，简体横排 (Lu Xun, five stories from Nahan, simplified Chinese, horizontal).
// Text: Chinese Wikisource (zh-hans conversion), public domain. Typeset with Typst for the
// Language test corpus; three footnotes are editorial notes written for the test.
#import "book.typ": *
#book(json("body.json"), font: ("Noto Serif SC",), size: 10.5pt, lang: "zh", region: "cn",
  indent: 2em, leading: 0.9em,
  title-page: [文本据维基文库（公有领域）。为测试语料用 Typst 排版。])
