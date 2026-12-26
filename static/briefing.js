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

  const section = (title, tag = "ul", className = "") => {
    const box = add(body, "section", "", "");
    add(box, "h2", "", title);
    write(`\n${title}`);
    return add(box, tag, className, "");
  };
  const item = (list, result, { quote, fact, note, tries = [] }) => {
    const row = add(list, "li", "item", "");
    mark(row, result.verdict);
    add(row, "strong", "", result.label);
    write(`- ${result.label} (${STATES[result.verdict].name})`);
    for (const [when, words] of tries) {
      const line = add(row, "p", "", `${when}: `);
      add(line, "q", "", words);
      write(`  ${when}: "${words}"`);
    }
    if (quote) {
      add(add(row, "p", "", "You said: "), "q", "", quote);
      write(`  You said: "${quote}"`);
    }
    if (fact) {
      add(row, "p", "fact", fact);
      write(`  Say this: ${fact}`);
    }
    if (note) add(row, "p", "small", note);
  };

  const rounds = cases || [{ topic, data }];
  const ideas = cases ? [] : data.now;
  const real = rounds.flatMap((r) => r.data.results);
  const facts = Object.assign({}, ...rounds.map((r) => r.data.revision));
  const all = cases ? real : ideas;
  const title = all.length ? headline(all) : "Nothing to brief you on yet.";
  $("briefing-title").textContent = title;
  $("receipt-what").textContent = cases ? "Pressure Round" : topic.title;
  $("receipt-when").textContent = new Date().toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  write(`Wobble briefing: ${cases ? "Pressure Round" : topic.title}\n${title}`);

  const helped = data?.helped || [];
  const firstWords = (result) => {
    const before = data && verdictOf(data.first, result.id);
    return before && before.evidence && before.evidence !== result.evidence ? before.evidence : "";
  };

  const clicked = ideas.filter((r) => r.verdict === "correct" && !helped.includes(r.id));
  if (clicked.length) {
    const list = section("What clicked");
    for (const r of clicked) {
      const before = firstWords(r);
      item(list, r, before ? { tries: [["At first", before], ["Then", r.evidence]] } : { quote: r.evidence });
    }
  }
  const withHelp = ideas.filter((r) => r.verdict === "correct" && helped.includes(r.id));
  if (withHelp.length) {
    const list = section("Clicked after a hint");
    for (const r of withHelp) item(list, r, { quote: r.evidence, note: "Wobble told you this one first, so try it again without help." });
  }
  if (data?.helped === null) write("I could not check which ideas needed a hint.");

  const shaky = ideas.filter((r) => r.verdict === "misconception" || r.verdict === "unclear");
  if (shaky.length) {
    const list = section("Still shaky");
    for (const r of shaky)
      item(list, r, { quote: r.evidence, fact: facts[r.id]?.fact,
        note: r.verdict === "unclear" ? "I found no exact words to back this up, so I did not judge it." : "" });
  }
  const missing = ideas.filter((r) => r.verdict === "missing");
  if (missing.length) {
    const list = section("You never said this");
    for (const r of missing) item(list, r, { fact: facts[r.id]?.fact });
  }
  for (const round of rounds) {
    if (!round.data.results.length) continue;
    const list = section(cases ? round.topic.title : "The real case");
    for (const r of round.data.results)
      item(list, r, { quote: r.evidence, fact: r.verdict === "correct" ? "" : facts[r.id]?.fact });
  }

  const order = cases ? real : topic.points;
  if (order.length) {
    const list = section(cases ? "Your answer outlines" : "Your answer, in order", "ol", "outline");
    for (const point of order) {
      add(add(list, "li", "", ""), "span", "", facts[point.id].fact);
      write(`- ${facts[point.id].fact}`);
    }
  }

  const todo = [...shaky, ...missing, ...withHelp, ...real.filter((r) => r.verdict !== "correct")];
  const checklist = section("Before you go in", "div", "checklist");
  const tasks = todo.slice(0, 4).map((r) => `Say it out loud without notes: ${r.label.replace(/[?.]$/, "")}.`);
  tasks.push(todo.length ? "Give one example from your own work." : "Say the whole answer once more, in under a minute.");
  for (const task of tasks) {
    const row = add(checklist, "label", "check", "");
    const box = add(row, "input", "", "");
    box.type = "checkbox";
    row.append(task);
    write(`[ ] ${task}`);
  }

  const links = [...new Set(Object.values(facts).flatMap((f) => f.sources))];
  if (links.length) {
    const list = section("Where this comes from", "ul", "sources");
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

  const weak = cases ? real.some((r) => r.verdict !== "correct") : ideas.some((r) => r.verdict !== "correct") || withHelp.length > 0;
  return { text: text.join("\n"), weak, steady: !todo.length };
}
