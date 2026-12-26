// The last screen: a receipt with your own words, the facts, and what to practise next.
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
  const parts = [
    [count(results, "correct"), "clicked"],
    [count(results, "misconception"), "still wobbly"],
    [count(results, "unclear"), "not sure"],
    [count(results, "missing"), "not said yet"],
  ].filter(([n]) => n);
  return `${parts.map(([n, name]) => `${n} ${name}`).join(", ")}.`;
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

// session: { topic, mode, data, cases }. cases is only used by the Pressure Round.
function showBriefing({ topic, mode, data, cases }) {
  const body = $("receipt-body");
  body.replaceChildren();
  const text = []; // the same briefing as plain text, for the copy button
  const write = (words) => text.push(words);

  // Two columns on a wide screen: what you still have to say, and what you already said.
  const [first, second, rest] = ["column", "column", "rest"].map((name) => add(body, "div", name, ""));
  const section = (title, className = "", place = first) => {
    const box = add(place, "section", className, "");
    add(box, "h2", "", title);
    write(`\n${title}`);
    return add(box, "ul", "", "");
  };
  const tick = (list, task) => {
    const row = add(list, "label", "check", "");
    add(row, "input", "", "").type = "checkbox";
    row.append(task);
  };
  // practise: an idea you still have to say, so it comes with the line to say and a box to tick.
  const item = (list, result, { tries = [], note, practise }) => {
    const row = add(list, "li", "item", "");
    mark(row, result.verdict);
    add(row, "strong", "", result.label);
    write(`${practise ? "[ ]" : "-"} ${result.label} (${STATES[result.verdict].name})`);
    for (const [when, words] of tries) {
      if (!words) continue;
      add(add(row, "p", "", `${when}: `), "q", "", words);
      write(`  ${when}: "${words}"`);
    }
    if (practise) {
      const fact = facts[result.id]?.fact || "";
      add(row, "p", "fact", fact);
      write(`  Say this: ${fact}`);
    }
    if (note) add(row, "p", "small", note);
    if (practise) tick(row, "I said it out loud");
  };

  const rounds = cases || [{ topic, data }];
  const ideas = cases ? [] : data.now;
  const real = rounds.flatMap((r) => r.data.results);
  const facts = Object.assign({}, ...rounds.map((r) => r.data.revision));
  const all = cases ? real : ideas;
  const right = count(all, "correct");
  $("briefing-title").textContent = all.length ? `${right} of ${all.length} clicked` : "Nothing to brief you on yet";
  $("tally").replaceChildren();
  for (const state of ["misconception", "unclear", "missing"]) {
    const n = count(all, state);
    if (!n) continue;
    const chip = add($("tally"), "li", state, "");
    const node = add(chip, "span", "mark", "");
    node.setAttribute("aria-hidden", "true");
    node.innerHTML = markIcon(state);
    chip.append(`${n} ${STATES[state].name.toLowerCase()}`);
  }
  $("receipt-what").textContent = cases ? "Pressure Round" : topic.title;
  $("receipt-when").textContent = new Date().toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  write(`Wobble briefing: ${cases ? "Pressure Round" : topic.title}\n${all.length ? headline(all) : ""}`);

  const helped = data?.helped || [];
  const tries = (result) => {
    const before = data && !cases && verdictOf(data.first, result.id);
    return before?.evidence && before.evidence !== result.evidence && result.evidence
      ? [["At first", before.evidence], ["Then", result.evidence]] : [["You said", result.evidence]];
  };
  const steadyIdea = (r) => r.verdict === "correct" && !helped.includes(r.id);
  const worst = ["misconception", "unclear", "missing", "correct"]; // a mistake is worse than a gap
  const todo = ideas.filter((r) => !steadyIdea(r)).sort((a, b) => worst.indexOf(a.verdict) - worst.indexOf(b.verdict));
  const clicked = ideas.filter(steadyIdea);

  if (todo.length) {
    const list = section("Say these out loud", "todo");
    for (const r of todo)
      item(list, r, { tries: tries(r), practise: true,
        note: r.verdict === "unclear" ? "I found no exact words to back this up, so I did not judge it."
          : r.verdict === "correct" ? "Wobble told you this one first, so say it again without help." : "" });
  }
  if (clicked.length) {
    const list = section("These clicked", "done", todo.length ? second : first);
    for (const r of clicked) item(list, r, { tries: tries(r) });
  }
  if (data?.helped === null) {
    const words = "I could not check which ideas needed a hint.";
    add(second, "p", "small", words);
    write(words);
  }
  for (const [i, round] of rounds.entries()) {
    if (!round.data.results.length) continue;
    const list = section(cases ? round.topic.title : "The real case", "", cases && i % 2 === 0 ? first : second);
    for (const r of round.data.results) item(list, r, { tries: [["You said", r.evidence]], practise: r.verdict !== "correct" });
  }

  const steady = !todo.length && !real.some((r) => r.verdict !== "correct");
  const last = section(todo.length ? "Then, before you go in" : "Before you go in", "last", todo.length ? first : second);
  for (const task of steady ? ["Say the whole answer once more, in under a minute."] : ["Say the whole answer in under a minute.", "Give one example from your own work."]) {
    tick(add(last, "li", "", ""), task);
    write(`[ ] ${task}`);
  }

  const order = cases ? real : topic.points;
  if (order.length) {
    const box = add(rest, "details", "", "");
    add(box, "summary", "", cases ? "The answers, in order" : "The whole answer, in order");
    write(`\n${cases ? "The answers, in order" : "The whole answer, in order"}`);
    const list = add(box, "ol", "outline", "");
    for (const point of order) {
      add(add(list, "li", "", ""), "span", "", facts[point.id].fact);
      write(`- ${facts[point.id].fact}`);
    }
  }

  const links = [...new Set(Object.values(facts).flatMap((f) => f.sources))];
  if (links.length) {
    const list = section("Where this comes from", "sources", rest);
    for (const url of links) {
      const link = add(add(list, "li", "", ""), "a", "", linkName(url));
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener";
      write(url);
    }
  }

  const madeByAi = rounds.some((r) => r.topic.made_by_ai);
  $("caveat").textContent = `${madeByAi
    ? "Sarvam wrote this lesson and checked it once more. No person has checked it, so look up anything that surprises you."
    : "The facts come from the AWS docs. An AI compared your words with them and it can be wrong, so check the quotes."
  } This is what came across today. It does not prove that you know the whole topic.`;
  write(`\n${$("caveat").textContent}`);

  return { text: text.join("\n"), weak: cases ? !steady : todo.length > 0, steady };
}
