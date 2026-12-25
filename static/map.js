// The last screen: two maps, the learner's own quotes, and what to read again.
// Every learner word goes through add(), which uses textContent.

const MARKS = { correct: "\u2713", misconception: "!", missing: "", unclear: "?" };

const verdictOf = (results, id) => results.find((item) => item.id === id);

function drawMap(parent, title, topic, results) {
  const figure = add(parent, "figure", "bridge", "");
  add(figure, "figcaption", "", title);
  if (topic.sides) {
    const heads = add(figure, "div", "sides", "");
    topic.sides.forEach((side) => add(heads, "b", "", side));
  }
  const planks = add(figure, "ul", "planks", "");
  for (const side of ["a", "both", "b"]) {
    for (const point of topic.points.filter((p) => p.side === side)) {
      const { verdict } = verdictOf(results, point.id);
      const plank = add(planks, "li", `plank side-${side} ${verdict}`, "");
      add(plank, "span", "mark", MARKS[verdict]).setAttribute("aria-hidden", "true");
      add(plank, "span", "", point.short);
      add(plank, "span", "unseen", `: ${VERDICTS[verdict]}`);
    }
  }
}

function drawKey(parent) {
  parent.replaceChildren();
  for (const verdict of ["correct", "misconception", "missing", "unclear"]) {
    const row = add(parent, "li", verdict, "");
    add(row, "span", "mark", MARKS[verdict]).setAttribute("aria-hidden", "true");
    add(row, "span", "", VERDICTS[verdict]);
  }
}

function said(parent, when, item) {
  const row = add(parent, "p", `said ${item.verdict}`, "");
  add(row, "b", "", `${when}: ${VERDICTS[item.verdict].toLowerCase()}`);
  if (item.evidence) add(row, "q", "", item.evidence);
}

function addList(parent, title, items, note) {
  if (!items.length) return;
  add(parent, "h3", "", title);
  if (note) add(parent, "p", "", note);
  const list = add(parent, "ul", "", "");
  for (const { now, tries, facts, askedInVain } of items) {
    const row = add(list, "li", now.verdict, "");
    add(row, "strong", "", now.label);
    tries.forEach(([when, item]) => said(row, when, item));
    if (askedInVain) add(add(row, "p", "said unclear", ""), "b", "", "After the question: it still did not come across");
    if (!facts) continue;
    add(row, "p", "fact", facts.fact);
    for (const source of facts.sources) {
      const link = add(row, "a", "", source.includes("/blogs/") ? "Read the AWS blog post" : "Read the AWS docs");
      link.href = source;
      link.target = "_blank";
      link.rel = "noopener";
    }
  }
}

function showMap(topic, { first, now, asked, questions, results: situation, revision }) {
  const count = (results) => results.filter((item) => item.verdict === "correct").length;
  const ideas = `of ${first.length} ideas`;
  const later = questions === 1 ? "After 1 question" : `After ${questions} questions`;
  $("map-count").textContent = questions
    ? `First try: ${count(first)} ${ideas}. ${later}: ${count(now)} ${ideas}. New situation: ${count(situation)} of ${situation.length}.`
    : `Your explanation: ${count(first)} ${ideas}. New situation: ${count(situation)} of ${situation.length}.`;

  $("maps").replaceChildren();
  drawMap($("maps"), questions ? "First try" : "Your explanation", topic, first);
  if (questions) drawMap($("maps"), later, topic, now);
  drawKey($("map-key"));

  const items = now.map((item) => {
    const before = verdictOf(first, item.id);
    const same = item.verdict === before.verdict && item.evidence === before.evidence;
    const tries = same ? [[questions ? "First try" : "You", before]] : [["First try", before], ["Later", item]];
    return { now: item, tries, askedInVain: same && item.verdict !== "correct" && asked.includes(item.id) };
  });
  items.push(...situation.map((now) => ({ now, tries: [["New situation", now]] })));

  const lists = $("map-lists");
  lists.replaceChildren();
  const settled = (item) => item.now.verdict === "correct";
  addList(lists, "Go over these again", items.filter((item) => !settled(item)).map((item) => ({ ...item, facts: revision[item.now.id] })),
    topic.made_by_ai ? "The short version of each one, written by Sarvam." : "The short version of each one, with a link to read more.");
  addList(lists, "You explained these", items.filter(settled));
}
