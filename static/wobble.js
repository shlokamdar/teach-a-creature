// Wobble and the map of ideas. The pictures come from the Stitch export, see design/HANDOFF.md.
// Nothing here ever receives learner text. Idea names go in through textContent.

// The four verdicts of the server. Colour is never the only sign: each one has its own mark and name.
const STATES = {
  correct: { name: "Steady" },
  misconception: { name: "Shaky" },
  unclear: { name: "Not sure" },
  missing: { name: "Not said yet" },
};
const MARK_ICONS = {
  correct: '<path d="M6 12.500l4 4 8-9"/>',
  misconception: '<path d="M4.500 13q3.700-7 7.500-1t7.500-1"/>',
  unclear: '<path d="M8.700 9a3.300 3.300 0 1 1 4.800 3q-1.500.8-1.500 2.300M12 17.800v.1"/>',
  missing: '<path d="M12 12v.1" stroke-width="4"/>',
};
const markIcon = (state) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round">${MARK_ICONS[state]}</svg>`;

// ---- Four expressions for everything Wobble does ----

const SPRITES = {
  listening: "art/wobble-listening.png",
  thinking: "art/wobble-thinking.png",
  confused: "art/wobble-confused.png",
  happy: "art/wobble-happy.png",
};
const EXPRESSION = {
  thinking: "thinking", asking: "thinking", confused: "confused", tired: "confused",
  excited: "happy", clicking: "happy", steady: "happy", celebrating: "happy", happy: "happy", delighted: "happy",
}; // everything else is the calm, listening face
for (const src of Object.values(SPRITES)) new Image().src = src; // so a change of face never flickers

function pose(img, mood) {
  if (!img) return;
  const src = SPRITES[EXPRESSION[mood] || "listening"];
  if (img.getAttribute("src") !== src) img.src = src;
  img.dataset.mood = mood; // the movement, see "Wobble moves" in style.css
}

// Restrained eye-blink pulse on active Wobble mascots; respects prefers-reduced-motion.
function triggerBlink() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  for (const img of document.querySelectorAll(".wobble")) {
    if (img.offsetParent === null) continue;
    if (["idle", "listening", "asking", "happy", "encouraging"].includes(img.dataset.mood || "idle")) {
      img.classList.add("blinking");
      setTimeout(() => img.classList.remove("blinking"), 170);
    }
  }
}
setInterval(() => {
  triggerBlink();
  if (Math.random() < 0.28) setTimeout(triggerBlink, 270);
}, 4200);

// ---- The map: one chip for each idea ----

// ideas: [{ id, name, side, state, onPick }]. A chip moves once when its state changes.
function drawIdeas(list, ideas) {
  const before = list.before || {};
  const key = JSON.stringify(ideas);
  if (key === list.shown) return; // nothing changed, so the chips keep their focus
  list.shown = key;
  list.before = Object.fromEntries(ideas.map((idea) => [idea.id, idea.state]));
  list.replaceChildren();
  list.hidden = !ideas.length;
  for (const { id, name, side, state, onPick } of ideas) {
    const row = add(list, "li", state, "");
    if (before[id] && before[id] !== state) row.classList.add("changed");
    const chip = add(row, onPick ? "button" : "span", "idea", "");
    if (onPick) {
      chip.type = "button";
      chip.onclick = onPick;
    }
    mark(chip, state);
    chip.append(name);
    if (side) add(chip, "small", "", side);
  }
}

// A Wobble with its map. show() draws both, feel() changes only the face.
const wobbleWith = (img, list) => ({
  show({ ideas, mood = "idle" }) {
    drawIdeas(list, ideas);
    pose(img, mood);
  },
  feel: (mood) => pose(img, mood),
});

// The bars that move with your voice. --loud goes from 0 to 1.
function putBars(place, n = 8) {
  for (let i = 0; i < n; i++) add(place, "b", "", "");
}
