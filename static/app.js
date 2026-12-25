const $ = (id) => document.getElementById(id);

const VERDICTS = {
  correct: "Got it",
  misconception: "Needs another look",
  missing: "Not mentioned",
  unclear: "Not sure",
};

let topic = null;
const drafts = {}; // keeps your text if you switch topics

async function api(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("The server is not answering. Is it still running?");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// textContent everywhere: learner text is never treated as HTML.
function add(parent, tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.append(node);
  return node;
}

function showResults(results) {
  const list = $("results");
  list.replaceChildren();
  for (const item of results) {
    const row = add(list, "li", item.verdict, "");
    add(row, "span", "badge", VERDICTS[item.verdict]);
    add(row, "strong", "", item.label);
    if (item.evidence) add(row, "q", "", item.evidence);
    if (item.verdict === "unclear") add(row, "small", "", "No exact quote backed this up, so it was not judged.");
  }
  $("notes").hidden = false;
  $("notes-title").focus();
}

function chooseTopic(next) {
  if (topic) drafts[topic.id] = $("explanation").value;
  topic = next;
  $("topic-title").textContent = topic.title;
  $("topic-prompt").textContent = topic.prompt;
  $("explanation").value = drafts[topic.id] || "";
  $("status").textContent = "";
  $("notes").hidden = true;
}

function showPicker(topics) {
  topics.forEach((item, index) => {
    const label = add($("topics"), "label", "topic", "");
    const radio = add(label, "input", "", "");
    radio.type = "radio";
    radio.name = "topic";
    radio.checked = index === 0;
    radio.addEventListener("change", () => chooseTopic(item));
    add(label, "span", "", item.title);
  });
  chooseTopic(topics[0]);
}

$("lesson").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("teach").disabled = $("picker").disabled = true;
  $("status").className = "";
  $("status").textContent = "Thinking about what you said...";
  try {
    const data = await api("/api/assess", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: topic.id, explanation: $("explanation").value }),
    });
    $("status").textContent = "";
    showResults(data.results);
  } catch (error) {
    $("status").className = "error";
    $("status").textContent = error.message;
  } finally {
    $("teach").disabled = $("picker").disabled = false;
  }
});

api("/api/topics")
  .then((topics) => {
    showPicker(topics);
    $("teach").disabled = false;
  })
  .catch((error) => {
    $("topic-title").textContent = "The lesson did not load";
    $("status").className = "error";
    $("status").textContent = error.message;
  });
