// The learning recap: your own words, the facts, and one thing to practise next.
// There is no score, because one short talk cannot give an honest one.
// Every learner word goes through add(), which uses textContent.

const verdictOf = (results, id) => results.find((item) => item.id === id);
const count = (results, verdict) => results.filter((item) => item.verdict === verdict).length;

function mark(parent, state) {
  const node = add(parent, "span", `mark ${state}`, "");
  node.innerHTML = markIcon(state);
  add(parent, "span", "sr", `${STATES[state].name}: `);
}

function drawKey(parent, states = ["correct", "misconception", "unclear", "missing"]) {
  parent.replaceChildren();
  for (const state of states) {
    const row = add(parent, "li", state, "");
    const node = add(row, "span", "mark", "");
    node.setAttribute("aria-hidden", "true");
    node.innerHTML = markIcon(state);
    add(row, "span", "", STATES[state].name);
  }
}

function headline(results) {
  return ["correct", "misconception", "unclear", "missing"].map((state) => [count(results, state), STATES[state].name.toLowerCase()])
    .filter(([n]) => n).map(([n, name]) => `${n} ${name}`).join(", ");
}

const PAGES = {
  "infrastructure-security.html": "Security groups and network ACLs compared",
  "VPC_SecurityGroups.html": "How security groups work",
  "custom-network-acl.html": "Custom network ACLs",
  "Concepts.MultiAZSingleStandby.html": "RDS Multi-AZ with one standby",
  "USER_ReadRepl.html": "RDS read replicas",
  "USER_ReadRepl.Promote.html": "Promoting a read replica",
  "id_credentials_temp.html": "Temporary credentials in IAM",
  "id_roles_use_switch-role-ec2.html": "IAM roles for apps on EC2",
  "choose-the-right-amazon-rds-deployment-option-single-az-instance-multi-az-instance-or-multi-az-database-cluster": "Choosing an RDS deployment option",
  "what-to-do-if-you-inadvertently-expose-an-aws-access-key": "What to do if you expose an access key",
};
// The rest get their name from the address, so a new source always has a readable link.
const linkName = (url) => {
  const parts = url.split("#")[0].split("/").filter(Boolean);
  const page = parts.pop();
  const words = page.replace(/\.html$/, "").replace(/^id_/, "IAM ").replace(/[-_.]+/g, " ")
    .replace(/\b(aws|iam|ec2|rds|s3|vpc|acl)\b/gi, (word) => word.toUpperCase());
  return `${url.includes("/blogs/") ? "AWS blog" : "AWS docs"}: ${PAGES[page] || words}`;
};

// Where an idea stands. "Getting there" is an idea that is right, but only after Wobble told it.
const GROUPS = [
  { id: "shaky", name: "Shaky" },
  { id: "getting", name: "Getting there" },
  { id: "steady", name: "Steady" },
  { id: "unsaid", name: "Not said yet" },
];
function groupOf(result, helped) {
  if (result.verdict === "missing") return "unsaid";
  if (result.verdict === "misconception") return "shaky";
  return result.verdict === "unclear" || helped.includes(result.id) ? "getting" : "steady";
}

// { topic, data, cases }. cases is only used by the Pressure Round.
function showRecap({ topic, data, cases }) {
  const text = []; // the same recap as plain text, for the copy button
  const write = (words) => text.push(words);
  const rounds = cases || [{ topic, data }];
  const ideas = cases ? rounds.flatMap((r) => r.data.results) : data.now;
  const real = cases ? [] : data.results;
  const facts = Object.assign({}, ...rounds.map((r) => r.data.revision));
  const helped = data?.helped || [];
  const weak = ideas.filter((r) => groupOf(r, helped) !== "steady");
  const steady = !weak.length && real.every((r) => r.verdict === "correct");
  const what = cases ? "Pressure Round" : topic.title;

  const share = count(ideas, "correct") / (ideas.length || 1);
  $("recap-what").textContent = what;
  $("briefing-title").textContent = !ideas.length ? "The desk is ready when you are." : share > 0 ? "One less thing to wobble about." : "The hard part is done. You started.";
  $("recap-says").textContent = steady ? "Everything you talked about held up, in your own words."
    : `Sunrise over the study desk. Here is where each idea settled, going by what you said out loud.${count(ideas, "misconception") ? "" : " Nothing shaky this time."}`;
  $("recap-count").textContent = ideas.length ? headline(ideas) : "";
  write(`Wobble learning recap: ${what}\n${headline(ideas)}`);

  const body = $("recap-body");
  body.replaceChildren();
  const quotes = (result) => {
    const before = data && !cases && verdictOf(data.first, result.id);
    return before?.evidence && before.evidence !== result.evidence && result.evidence
      ? [["At first", before.evidence], ["Then", result.evidence]] : [["You said", result.evidence]];
  };
  // One idea: what it is, what you said, and the line to say if it is not steady yet.
  const concept = (list, result, { note = "", said, check }) => {
    const row = add(list, "li", "concept", "");
    add(row, "strong", "", result.label);
    write(`- ${result.label}`);
    if (note) add(row, "span", "small", note);
    for (const [when, words] of said) {
      if (!words) continue;
      const line = add(row, "p", "said", `${when}: `);
      add(line, "q", "", words);
      write(`  ${when}: "${words}"`);
    }
    if (!check) return;
    const fact = facts[result.id]?.fact || "";
    add(row, "span", "", fact);
    write(`  Say this: ${fact}`);
    const box = add(row, "label", "check", "");
    add(box, "input", "", "").type = "checkbox";
    box.append("I said it out loud");
  };

  const column = (parent, { id, name }, items, number = "idea") => {
    const box = add(parent, "section", `card column ${id}`, "");
    const head = add(box, "header", "", "");
    add(head, "h2", "", name);
    add(head, "span", "mono", `${items.length} ${number}${items.length === 1 ? "" : "s"}`);
    write(`\n${name}`);
    return add(box, "ul", "", "");
  };

  if (ideas.length) {
    const columns = add(body, "div", "columns", "");
    const filled = GROUPS.map((group) => ({ ...group, items: ideas.filter((r) => groupOf(r, helped) === group.id) })).filter((group) => group.items.length);
    for (const { items, ...group } of filled) {
      const list = column(filled.length > 3 && group.id === "unsaid" ? body : columns, group, items);
      for (const r of items)
        concept(list, r, { said: quotes(r), check: group.id !== "steady",
          note: r.verdict === "unclear" ? "I found no exact words to back this up, so I did not judge it."
            : helped.includes(r.id) && r.verdict === "correct" ? "Wobble told you this one first. Say it again without help." : "" });
    }
  }
  if (data?.helped === null) add(body, "p", "small", "I could not check which ideas needed a hint.");

  if (real.length) {
    const right = real.every((r) => r.verdict === "correct");
    const list = column(body, { id: right ? "steady case" : "getting case", name: right ? "The real case held up" : "The real case" }, real, "point");
    for (const r of real) concept(list, r, { said: [["You said", r.evidence]], check: r.verdict !== "correct" });
  }

  // One next step, about the idea that needs it most: a mistake is worse than a gap.
  const worst = ["misconception", "unclear", "missing", "correct"];
  const first = [...weak].sort((a, b) => worst.indexOf(a.verdict) - worst.indexOf(b.verdict))[0];
  $("recap-next").hidden = false;
  if (cases) {
    $("next-title").textContent = first ? "Try the shaky cases once more." : "Take it to a call.";
    $("next-text").textContent = first ? `Start with ${first.label.replace(/[?.]$/, "").toLowerCase()}, then say why out loud.` : "Every case held up. Say it out loud to Wobble, without notes.";
  } else {
    $("next-title").textContent = first ? `Untangle this in Warm Up: ${first.label}` : "Put it under pressure.";
    $("next-text").textContent = first ? "Wobble starts with this one and keeps everything that is already steady." : "Everything is steady at the desk. Try real cases next.";
  }
  write(`\nNext: ${$("next-title").textContent}`);

  const more = $("recap-more");
  more.replaceChildren();
  const order = cases ? ideas : topic.points;
  if (order.length) {
    const box = add(more, "details", "", "");
    add(box, "summary", "", "The whole answer, in order");
    write("\nThe whole answer, in order");
    const list = add(box, "ol", "", "");
    for (const point of order) {
      add(list, "li", "", facts[point.id].fact);
      write(`- ${facts[point.id].fact}`);
    }
  }
  const links = [...new Set(Object.values(facts).flatMap((f) => f.sources))];
  if (links.length) {
    const box = add(more, "details", "", "");
    add(box, "summary", "", "Where this comes from");
    const list = add(box, "ul", "", "");
    for (const url of links) {
      const link = add(add(list, "li", "", ""), "a", "", linkName(url));
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener";
      write(url);
    }
  }

  $("recap-actions").hidden = false;
  $("copy").hidden = false;
  $("caveat").textContent = `${rounds.some((r) => r.topic.made_by_ai)
    ? "Sarvam wrote this lesson and checked it once more. No person has checked it, so look up anything that surprises you."
    : "The facts come from the AWS docs. An AI compared your words with them and it can be wrong, so check the quotes."
  } This is what came across today. It does not prove that you know the whole topic.`;
  write(`\n${$("caveat").textContent}`);
  return { text: text.join("\n"), next: { weak: cases ? Boolean(weak.length) : Boolean(first) } };
}

// Nothing practised yet. An invitation, not an example.
function emptyRecap() {
  $("recap-what").textContent = "";
  $("briefing-title").textContent = "Nothing to look back on yet.";
  $("recap-says").textContent = "After a session, you find your own words here, sorted into shaky, getting there and steady.";
  $("recap-count").textContent = "";
  for (const id of ["recap-body", "recap-more"]) $(id).replaceChildren();
  $("recap-next").hidden = $("copy").hidden = true;
  $("recap-actions").hidden = false;
  $("caveat").textContent = "";
}
