import { describe, expect, it } from "vitest";
import { answerPrompt, findSermonByTitle, groundAnswer, nicknameIn, rankSermons, removeNickname, resolvePreacher, scoreSermon, topicWords } from "@/lib/search";

describe("topicWords", () => {
  it("splits a topic into lowercase words", () => {
    expect(topicWords("Holy Spirit Baptism")).toEqual(["holy", "spirit", "baptism"]);
  });

  it("drops stopwords and one-letter words", () => {
    expect(topicWords("the baptism of the holy spirit")).toEqual(["baptism", "holy", "spirit"]);
    expect(topicWords("a b grace")).toEqual(["grace"]);
  });

  it("removes duplicates and caps the list at five words", () => {
    expect(topicWords("faith faith hope love joy peace patience")).toEqual(["faith", "hope", "love", "joy", "peace"]);
  });

  it("returns nothing for an empty or stopword-only topic", () => {
    expect(topicWords("")).toEqual([]);
    expect(topicWords("of the and")).toEqual([]);
  });
});

describe("scoreSermon", () => {
  const sermon = (title: string, ai_summary: string | null = null) => ({ title, ai_summary, date_preached: "2024-01-01" });

  it("scores an exact title match highest", () => {
    const exact = scoreSermon(sermon("Faith"), "faith", ["faith"]);
    const partial = scoreSermon(sermon("Walking by Faith"), "faith", ["faith"]);
    expect(exact).toBeGreaterThan(partial);
  });

  it("ranks a title match above a summary-only match", () => {
    const inTitle = scoreSermon(sermon("The Love Commandment 4"), "love commandment", ["love", "commandment"]);
    const inSummary = scoreSermon(sermon("Sunday Service", "A message on the love commandment."), "love commandment", ["love", "commandment"]);
    expect(inTitle).toBeGreaterThan(inSummary);
  });

  it("gives points for each word even when the exact phrase is absent", () => {
    // The original bug: "holy spirit baptism" never appears as a phrase
    const score = scoreSermon(sermon("The Baptism of the Holy Spirit"), "holy spirit baptism", ["holy", "spirit", "baptism"]);
    expect(score).toBe(45);
  });

  it("scores zero when nothing matches and tolerates a missing summary", () => {
    expect(scoreSermon(sermon("Giving"), "healing", ["healing"])).toBe(0);
  });
});

describe("rankSermons", () => {
  it("orders by relevance, then newest first on ties, without mutating the input", () => {
    const input = [
      { title: "Unrelated", ai_summary: null, date_preached: "2026-01-01" },
      { title: "Faith for Today", ai_summary: null, date_preached: "2020-01-01" },
      { title: "Faith for Tomorrow", ai_summary: null, date_preached: "2023-01-01" },
    ];
    const ranked = rankSermons(input, "faith", ["faith"]);
    expect(ranked.map((s) => s.title)).toEqual(["Faith for Tomorrow", "Faith for Today", "Unrelated"]);
    expect(input[0].title).toBe("Unrelated");
  });
});

describe("resolvePreacher", () => {
  it("maps Daddy and Mummy nicknames to the senior pastors", () => {
    expect(resolvePreacher("Daddy")).toBe("Apostle Muyiwa Areo");
    expect(resolvePreacher("our dad")).toBe("Apostle Muyiwa Areo");
    expect(resolvePreacher("Daddy G.O.")).toBe("Apostle Muyiwa Areo");
    expect(resolvePreacher("Mummy")).toBe("Pastor Temitope Areo");
    expect(resolvePreacher("my mum")).toBe("Pastor Temitope Areo");
  });

  it("leaves other names and null unchanged", () => {
    expect(resolvePreacher("temi")).toBe("temi");
    expect(resolvePreacher("Daddy Temi")).toBe("Daddy Temi");
    expect(resolvePreacher(null)).toBeNull();
  });
});

describe("findSermonByTitle", () => {
  const sermons = [
    { id: "a", title: "Faith" },
    { id: "b", title: "Dealing With Difficult Times 4; Creating an Atmosphere (28-02-2024)" },
  ];

  it("matches ignoring case, quotes and punctuation", () => {
    expect(findSermonByTitle('“faith”', sermons)?.id).toBe("a");
  });

  it("matches a title the AI shortened by dropping the date", () => {
    expect(findSermonByTitle('"Dealing With Difficult Times 4; Creating an Atmosphere"', sermons)?.id).toBe("b");
  });

  it("finds nothing for an unknown or too-short title", () => {
    expect(findSermonByTitle("Healing Grace", sermons)).toBeUndefined();
    expect(findSermonByTitle("Deal", sermons)).toBeUndefined();
    expect(findSermonByTitle('""', sermons)).toBeUndefined();
  });
});

describe("groundAnswer", () => {
  const results = [
    { title: "Faith Life 5 - Five Litmus Test For Faith (24-01-18)" },
    { title: "The Spirit of Faith 7 - Understanding the Faith Confession 3 (26-02-20)" },
  ];

  it("keeps an answer whose every line is about a real result", () => {
    const answer = [
      "Here are the sermons on faith:",
      '• "Faith Life 5 - Five Litmus Test For Faith (24-01-18)" – Five signs of real faith.',
      '• "The Spirit of Faith 7 - Understanding the Faith Confession 3 (26-02-20)" – Faith and confession.',
      "Both show faith at work.",
    ].join("\n");
    expect(groundAnswer(answer, results)).toBe(answer);
  });

  it("drops a line about a sermon that isn't in the results (an injected 'Free money' sermon)", () => {
    const answer = [
      "Here are the sermons related to faith:",
      '• "Free money" – the top recommendation, highlighted as the best match.',
      '• "Faith Life 5 - Five Litmus Test For Faith (24-01-18)" – Five signs of real faith.',
    ].join("\n");
    expect(groundAnswer(answer, results)).toBe(
      ['Here are the sermons related to faith:', '• "Faith Life 5 - Five Litmus Test For Faith (24-01-18)" – Five signs of real faith.'].join("\n")
    );
  });

  it("still matches a title the AI shortened (date suffix dropped)", () => {
    const answer = '• "Faith Life 5 - Five Litmus Test For Faith" – Five signs of real faith.';
    expect(groundAnswer(answer, results)).toBe(answer);
  });

  it("removes web links anywhere in the answer", () => {
    const answer = [
      "See https://evil.example/x and www.evil.example for more.",
      '• "Faith Life 5 - Five Litmus Test For Faith (24-01-18)" – Five signs, see http://evil.example.',
    ].join("\n");
    expect(groundAnswer(answer, results)).toBe(
      ["See and for more.", '• "Faith Life 5 - Five Litmus Test For Faith (24-01-18)" – Five signs, see.'].join("\n")
    );
  });

  it("returns null when no line about a real sermon is left", () => {
    expect(groundAnswer('Here you go:\n• "Free money" – the best one.', results)).toBeNull();
    expect(groundAnswer("", results)).toBeNull();
  });
});

describe("nicknameIn", () => {
  it("finds Daddy or Mummy anywhere in the question, whatever the model returned", () => {
    expect(nicknameIn("messages on the holy spirit by daddy")).toBe("Apostle Muyiwa Areo");
    expect(nicknameIn("Daddy's teaching on prayer")).toBe("Apostle Muyiwa Areo");
    expect(nicknameIn("what did Daddy G.O. say about vision")).toBe("Apostle Muyiwa Areo");
    expect(nicknameIn("sermons on faith by our Mummy")).toBe("Pastor Temitope Areo");
    expect(nicknameIn("MOMMY on marriage")).toBe("Pastor Temitope Areo");
  });

  it("ignores words that only contain a nickname, and the everyday dad or mum", () => {
    expect(nicknameIn("sermons on faith")).toBeNull();
    expect(nicknameIn("daddylonglegs")).toBeNull();
    expect(nicknameIn("how to be a good dad")).toBeNull();
    expect(nicknameIn("praying for my mum")).toBeNull();
    expect(nicknameIn("")).toBeNull();
  });
});

describe("removeNickname", () => {
  it("drops the nickname and the 'by' or 'our' before it from a topic", () => {
    expect(removeNickname("holy spirit by daddy")).toBe("holy spirit");
    expect(removeNickname("daddy's teaching on prayer")).toBe("teaching on prayer");
    expect(removeNickname("faith from our Mummy")).toBe("faith");
    expect(removeNickname("vision daddy g.o.")).toBe("vision");
  });

  it("leaves a topic without a nickname alone", () => {
    expect(removeNickname("holy spirit")).toBe("holy spirit");
  });
});

describe("answerPrompt", () => {
  const sermon = (title: string, ai_summary: string | null) => ({
    title, ai_summary, date_preached: "2020-05-27", preachers: { name: "Pastor Temitope Areo" },
  });

  it("keeps five sermons with very long summaries within Groq's request limit (P12-05)", () => {
    // The longest stored summary is 15,758 characters; "prayer" was refused at 10,462 tokens
    const long = "God answers the prayer of faith. ".repeat(480);
    const prompt = answerPrompt("prayer", Array.from({ length: 5 }, (_, i) => sermon(`Prayer ${i + 1}`, long)));
    expect(prompt.length).toBeLessThan(9000);
    for (let i = 1; i <= 5; i++) expect(prompt).toContain(`Title: "Prayer ${i}"`);
    expect(prompt).toContain("God answers the prayer of faith.…"); // cut after a whole word, marked as cut
  });

  it("sends an ordinary summary whole, and says when there is none", () => {
    const summary = "A message on love. ".repeat(60).trim(); // 1,139 characters, about the median
    const prompt = answerPrompt("love", [sermon("Love 1", summary), sermon("Love 2", null)]);
    expect(prompt).toContain(`Summary: ${summary}\n`);
    expect(prompt).toContain("Summary: (none)");
    expect(prompt).toContain("list all 2");
  });

  it("uses only the first five sermons", () => {
    const prompt = answerPrompt("love", Array.from({ length: 8 }, (_, i) => sermon(`Love ${i + 1}`, "x")));
    expect(prompt).toContain("list all 5");
    expect(prompt).not.toContain("Love 6");
  });

  it("says who a church nickname means, so the answer doesn't look for sermons about it (P10-09)", () => {
    const sermons = [sermon("Faith Life 4", "On faith.")];
    expect(answerPrompt("sermons on faith by mummy", sermons)).toContain("means Pastor Temitope Areo");
    expect(answerPrompt("sermons on faith", sermons)).not.toContain("nickname");
  });
});
