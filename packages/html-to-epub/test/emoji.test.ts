import { describe, expect, it } from "vitest";
import { emojiAsText, emojiName } from "../src/emoji.ts";

describe("emoji in the text, which e-reader fonts do not draw", () => {
  it("drop when they decorate: opening or closing a block, by a sentence's end, in a run", () => {
    expect(emojiAsText("<p>🔵 The terms were set on Monday.</p>")).toBe(
      "<p>The terms were set on Monday.</p>",
    );
    expect(emojiAsText("<p>Stay gold, friends. 💛</p>")).toBe("<p>Stay gold, friends.</p>");
    expect(emojiAsText("<p>What was I thinking?? 😂 Anyway, here it is.</p>")).toBe(
      "<p>What was I thinking?? Anyway, here it is.</p>",
    );
    expect(emojiAsText("<p>I don't love this behaviour 😅. We move on.</p>")).toBe(
      "<p>I don't love this behaviour. We move on.</p>",
    );
    expect(emojiAsText("<p>Responses for the film 🙏🏻😎😎💥 blockbuster ahead</p>")).toBe(
      "<p>Responses for the film blockbuster ahead</p>",
    );
    expect(emojiAsText("<li>🎧 Listen to the interview.</li>")).toBe(
      "<li>Listen to the interview.</li>",
    );
    expect(emojiAsText("<p>Line one 🔥<br/>🎉 line two</p>")).toBe("<p>Line one<br/>line two</p>");
  });

  it("become their names when they stand for a word", () => {
    expect(emojiAsText("<p>Cabernet 🔴 – not ideal, too tannic.</p>")).toBe(
      "<p>Cabernet [red circle] – not ideal, too tannic.</p>",
    );
    expect(emojiAsText("<p>We mark these offers with a balloon (🎈) from now on.</p>")).toBe(
      "<p>We mark these offers with a balloon (balloon) from now on.</p>",
    );
    expect(emojiAsText("<p>Love 💙Hashtag team</p>")).toBe("<p>Love [blue heart] Hashtag team</p>");
    expect(emojiAsText("<p>Congratulations 🎉 your paper changed my mind</p>")).toBe(
      "<p>Congratulations [party popper] your paper changed my mind</p>",
    );
    expect(emojiAsText("<p>Made by people in <a href='#'>🇵🇱</a> today</p>")).toBe(
      "<p>Made by people in <a href='#'>[flag Poland]</a> today</p>",
    );
  });

  it("keep their names in code and when a block is nothing else", () => {
    expect(emojiAsText("<pre><code>// 🔴 Avoid: state in an Effect\n</code></pre>")).toBe(
      "<pre><code>// [red circle] Avoid: state in an Effect\n</code></pre>",
    );
    expect(emojiAsText("<p>Use <code>🚀</code> here.</p>")).toBe(
      "<p>Use <code>[rocket]</code> here.</p>",
    );
    expect(emojiAsText("<table><tr><td>Merlot</td><td>🟢</td></tr></table>")).toBe(
      "<table><tr><td>Merlot</td><td>[green circle]</td></tr></table>",
    );
  });

  it("leave symbols text fonts draw, tags, attributes and entities alone", () => {
    const kept = '<p>✅ Done · ❌ not yet · ⚠️ careful → next © 2026 ★ <img alt="🎉"/></p>';
    expect(emojiAsText(kept)).toBe(kept);
    expect(emojiAsText("<p>Salt &amp; pepper 🧂 to taste &lt;3</p>")).toBe(
      "<p>Salt &amp; pepper [salt] to taste &lt;3</p>",
    );
    expect(emojiAsText("<p>A picture \u00010\u0001 🎨 and words.</p>")).toBe(
      "<p>A picture \u00010\u0001 [artist palette] and words.</p>",
    );
  });

  it("are named without skin tone, by their first part, or by a flag's letters", () => {
    expect(emojiName("👍🏽")).toBe("thumbs up");
    expect(emojiName("🤦🏻‍♀️")).toBe("woman facepalming");
    expect(emojiName("👩🏿‍🦲")).toBe("woman bald");
    expect(emojiName("🇫🇷")).toBe("flag France");
    expect(emojiName("🇽🇽")).toBe("flag XX");
  });
});
