// Wobble, drawn in code. There are two poses:
//   wobble(mood)                 the small one, for the logo, cards, errors and the briefing
//   mindOn(element).show(...)    the big one, where every fold of the brain holds one idea
// Nothing here ever receives learner text. Idea names go in through textContent.

const INK = "#281c38";
const SKIN = "#ff9994";
const FOLD_LINE = "#bd474f";

// The four verdicts of the server, plus "sealed" for the Interview Room, where nothing is shown yet.
// Colour is never the only sign: every state also has its own mark, edge, line and name.
const STATES = {
  correct: { name: "Clicked", fill: "#9beaca", shade: "#6fd0ab", edge: "#1f7a58" },
  misconception: { name: "Wobbly", fill: "#ffda68", shade: "#f2bd3c", edge: "#8a5a00" },
  unclear: { name: "Not sure", fill: "#e3d6ff", shade: "#c6b0f7", edge: "#5f3fb8" },
  missing: { name: "Not said yet", fill: "#ffcabf", shade: "#f7ac9f", edge: "#a34a4a" },
  sealed: { name: "Sealed until the briefing", fill: "#ff9994", shade: "#f47579", edge: "#bd474f" },
};

const MOODS = ["idle", "ringing", "listening", "confused", "thinking", "asking", "talking", "encouraging",
  "excited", "clicking", "steady", "celebrating", "tired"];

const line = (d, width = 6, colour = INK, fill = "none") =>
  `<path d="${d}" fill="${fill}" stroke="${colour}" stroke-width="${width}"/>`;
const oval = (x, y, rx, ry, fill, width = 0) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke-width="${width}"/>`;
const spark = (x, y, r, fill = "#ffcf48") =>
  `<g class="spark" transform="translate(${x} ${y}) scale(${r / 20})">${line("M0 -24Q4 -4 20 0Q4 4 0 24Q-4 4 -20 0Q-4 -4 0 -24Z", 3.5, INK, fill)}</g>`;

const isHappy = (mood) => ["excited", "clicking", "celebrating"].includes(mood);

// Eyes, cheeks and mouth around the point 246, 225.
function face(mood) {
  const closed = ["steady", "celebrating", "tired"].includes(mood);
  const eye = (x) => {
    if (closed || (mood === "encouraging" && x > 246)) {
      const curve = mood === "celebrating" || mood === "encouraging" ? -27 : mood === "tired" ? 5 : 17;
      return line(`M${x - 15} 211q15 ${curve} 30 0`, 9);
    }
    const [dx, dy] = mood === "thinking" ? [5, -14] : [-4, -11];
    return `<g class="eye">${oval(x, 206, 17, mood === "confused" ? 21 : 29, INK)}${oval(x + dx, 206 + dy, 5, 7, "white")}</g>`;
  };
  const smile = `<g class="jaw">${line("M218 231Q247 240 274 230Q270 268 246 268Q223 268 218 231Z", 6, INK, INK)}${line("M228 254q17-15 36-1q-17 25-36 1", 0, INK, "#ff787d")}</g>`;
  const mouths = {
    confused: line("M230 250q13-16 32-4"),
    thinking: line("M232 250q14-9 27 0"),
    asking: oval(246, 246, 10, 13, INK),
    ringing: oval(246, 246, 10, 13, INK),
    idle: smile,
    talking: smile,
  };
  const extras = {
    confused: line("M175 173l21-9M289 159l22 11"),
    thinking: line("M176 163l22-4M286 165l24 6"),
    asking: line("M153 184h78v29q-5 33-40 29t-38-58M261 184h78q-2 62-40 58t-38-58M231 199h30"),
  };
  return oval(163, 236, 20, 10, "#f56a72") + oval(329, 236, 20, 10, "#f56a72") + eye(196) + eye(296) +
    (mouths[mood] || (isHappy(mood) ? smile : line("M227 240q19 22 38 0"))) + (extras[mood] || "");
}

const pad = (flip, turn, x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${flip ? -size : size} ${size}) rotate(${turn}) translate(-87 -211)"><rect x="54" y="169" width="53" height="91" rx="24" fill="#7240df"/><rect x="80" y="158" width="32" height="109" rx="16" fill="#422076"/>${line("M64 193v20", 6, "#d5baff")}</g>`;

const svg = (body, box, name) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" ${name ? `role="img" aria-label="${name}"` : 'aria-hidden="true"'} fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

// ---- The small pose ----

const SHELL = "M245 82C207 46 150 70 145 109C108 105 80 142 94 178C61 202 79 257 111 262C114 301 162 319 190 303Q240 336 282 306C314 326 365 304 369 277C419 272 439 213 406 181C425 138 389 100 353 106C342 60 279 42 245 82Z";

function wobble(mood = "idle", name = "") {
  const armsUp = ["ringing", "excited", "clicking", "celebrating"].includes(mood);
  const arm = (flip) =>
    `<g transform="${flip ? "translate(500) scale(-1 1)" : ""}">${line(flip || armsUp ? "M118 235Q62 276 46 207" : "M116 238Q68 246 56 285", 11)}${oval(flip || armsUp ? 45 : 55, flip || armsUp ? 205 : 283, 13, 17, INK)}</g>`;
  const band = "M85 204C48 -32 453 -42 415 209";
  const tilt = { confused: 8, steady: 0, tired: 6 }[mood] ?? (isHappy(mood) ? -7 : -3);
  const extras = {
    confused: line("M437 82c0-36 57-25 36 1l-20 17m-4 17v1", 10),
    asking: line("M437 62c0-36 57-25 36 1l-20 17m-4 17v1", 10),
    tired: line("M436 96h24l-24 25h24M468 54h17l-17 17h17"),
    clicking: spark(248, 22, 24) + spark(436, 92, 18),
    ringing: line("M41 115q-24 28-13 53M20 103q-22 29-15 57M456 111q25 17 22 52M476 98q27 18 25 59"),
  };
  const folds = "M245 82q21 32-10 54q-13 10-37 6q-34-6-48 19M145 109q30 8 40-12M352 106q-40 0-46 34q-3 16-27 12M309 132q31-15 56 15M115 262q22-2 28-19M369 277q-33-2-36-19M190 303q-16-10-10-25M282 306q-12-12-6-23";
  return svg(
    oval(245, 392, 125, 10, "#39204122") +
      `<g class="actor ${mood}" transform="rotate(${tilt} 250 206)">` +
      line("M209 296Q202 344 160 342M295 300Q286 347 326 348", 13) + oval(157, 341, 21, 14, INK) + oval(333, 346, 21, 14, INK) +
      arm(0) + arm(1) + line(band, 25) + line(band, 13, "#9664ff") + line(SHELL, 6, INK, SKIN) +
      line("M116 268Q147 303 190 282Q231 313 282 287Q330 308 367 263Q395 262 406 235Q393 271 367 273Q352 316 282 302Q241 333 190 299Q139 316 116 268", 0, INK, "#f47579") +
      line(folds, 7, FOLD_LINE) + line("M164 95q19-24 53-15M272 77q22-13 47 3M111 151q2-16 20-24", 9, "#ffd0bc") +
      pad(0, -10, 87, 211, 1) + pad(1, -10, 413, 211, 1) + face(mood) +
      (extras[mood] || (isHappy(mood) ? spark(446, 96, 20) + spark(50, 106, 15) + spark(424, 312, 12, "#99efd2") : "")) +
      "</g>",
    "-40 -44 580 462", name);
}

const LOGO = svg(
  line("M31 12C23 3 10 9 11 21C-2 27 5 48 16 47Q23 58 32 51Q45 57 49 46C62 45 65 25 53 20C54 8 38 3 31 12Z", 4, INK, SKIN) +
    line("M31 12q5 9 -4 10M13 21q9 0 9 -5", 3) + oval(23, 32, 3, 6, INK) + oval(41, 32, 3, 6, INK) + line("M28 39q4 5 8 0", 3), "0 0 64 64");

// ---- The big pose: one fold for each idea ----
//
// The ideas are shared between the two halves of the brain, so an odd number leaves one half with
// bigger folds. Everything is worked out from the number of ideas, from 1 up to about 8.

const TOP = 112; // where the brain starts, under the headphones
const ROW = 122;
const MIDDLE = 320;

const round = (n) => Math.round(n * 10) / 10;
const cubic = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
};
const bump = (a, b, height) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dy) || 1;
  const out = [(-dy / long) * height, (dx / long) * height]; // away from the brain when walking down its left side
  return [a, [a[0] + dx * 0.04 + out[0], a[1] + dy * 0.04 + out[1]], [a[0] + dx * 0.96 + out[0], a[1] + dy * 0.96 + out[1]], b];
};
const flip = (points) => points.map((point) => point.map(([x, y]) => [2 * MIDDLE - x, y]));

function plan(count) {
  const left = Math.max(1, Math.ceil(count / 2));
  const right = Math.max(1, count - left);
  const height = Math.max(left * ROW, count < 3 ? 230 : 300);
  const chin = TOP + height;
  // One half of the outline, from the notch at the top down to the chin, drawn for the left side.
  const half = (rows) => {
    const at = (i) => {
      const f = i / rows;
      return [f < 0.45 ? 62 : f < 0.8 ? 44 : 74, TOP + height * f];
    };
    const notch = [MIDDLE, TOP + 24];
    const parts = [];
    let from = notch;
    for (let i = 1; i <= rows; i++) {
      const to = at(i);
      if (i === 1) {
        const shoulder = [72, TOP + Math.min(height / rows, 150) * 0.36];
        parts.push([from, [300, TOP - 66], [112, TOP - 74], shoulder]);
        from = shoulder;
      }
      parts.push(bump(from, to, Math.min(44, 12 + (to[1] - from[1]) * 0.26)));
      from = to;
    }
    parts.push(bump(from, [150, chin + 150], 60), bump([150, chin + 150], [262, chin + 178], 34));
    return { parts, notches: Array.from({ length: rows }, (_, i) => at(i + 1)) };
  };
  const a = half(left);
  const b = half(right);
  b.parts = flip(b.parts);
  b.notches = b.notches.map(([x, y]) => [2 * MIDDLE - x, y]);
  const curve = (part) => `C${part.slice(1).map((p) => p.map(round).join(" ")).join(" ")}`;
  const outline = `M${a.parts[0][0].map(round).join(" ")}` + a.parts.map(curve).join("") +
    `C276 ${chin + 218} 364 ${chin + 218} 378 ${chin + 178}` +
    [...b.parts].reverse().map((part) => curve([...part].reverse())).join("") + "Z";

  const crack = (y) => MIDDLE + 10 * Math.sin(((y - TOP) / height) * Math.PI * 2.4); // between the halves
  const along = (from, to) => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 10));
    return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps).map((y) => `L${round(crack(y))} ${round(y)}`).join("");
  };
  // The line under a fold, from the outside to the middle.
  const under = ([x, y], last) => {
    const end = [crack(y), y];
    const dx = end[0] - x;
    return last ? [[x, y], [x + dx * 0.25, y + 26], [x + dx * 0.8, y + 26], end]
      : [[x, y], [x + dx * 0.3, y - 22], [x + dx * 0.65, y + 22], end];
  };
  const side = (half, isLeft, start) => half.notches.map((notch, i) => {
    const above = i ? half.notches[i - 1] : null;
    const top = above ? under(above, false) : null;
    const bottom = under(notch, i === half.notches.length - 1);
    const far = isLeft ? -60 : 700;
    const topY = above ? above[1] : TOP - 70;
    const shape = (top ? `M${round(top[3][0])} ${round(top[3][1])}${curve([...top].reverse())}` : `M${round(crack(TOP))} ${topY}`) +
      `L${far} ${round(topY)}L${far} ${round(notch[1])}L${bottom[0].map(round).join(" ")}${curve(bottom)}${along(notch[1], above ? above[1] : TOP - 20)}Z`;
    // Room for the name: as wide as the brain is at that height.
    const from = above ? above[1] + 8 : TOP + 6;
    const to = notch[1] - 6;
    let edge = isLeft ? -Infinity : Infinity;
    for (const part of half.parts) {
      for (let t = 0; t <= 1; t += 0.05) {
        const [x, y] = cubic(...part, t);
        if (y > (from + to) / 2 - 36 && y < (from + to) / 2 + 36 && (isLeft ? x < 250 : x > 390)) edge = isLeft ? Math.max(edge, x) : Math.min(edge, x);
      }
    }
    const room = isLeft ? [edge + 14, MIDDLE - 14] : [MIDDLE + 16, edge - 14];
    return { shape, order: start + i, line: `M${bottom[0].map(round).join(" ")}${curve(bottom)}`, from, to, left: room[0], right: room[1], isLeft };
  });
  const folds = [...side(a, true, 0), ...side(b, false, left)].slice(0, Math.max(count, 2));
  return { outline, folds, chin, crackLine: `M${round(crack(TOP + 22))} ${TOP + 22}${along(TOP + 22, chin)}`, height: chin + 268 };
}

// The line that gives Wobble its name: it shakes, and goes flat once the idea is steady.
function steadiness(state, x, y, width) {
  const colour = STATES[state].edge;
  if (state === "correct") return line(`M${x} ${y}h${width}`, 5, colour);
  if (state === "unclear") return `<path d="M${x} ${y}h${width}" stroke="${colour}" stroke-width="6" stroke-dasharray="1 13"/>`;
  if (state === "misconception") return `<g class="shaky">${line(`M${x} ${y}` + "q6 -11 12 0t12 0".repeat(Math.max(1, Math.round(width / 24))), 5, colour)}</g>`;
  return "";
}

// A closed fold looks like any other brain, so it gives nothing away.
function curl({ left, right, from, to, isLeft, order }) {
  const [w, h] = [right - left, Math.min(to - from, 130)];
  const [x, y, d] = [isLeft ? left + w * 0.16 : right - w * 0.16, (from + to) / 2 + (order % 2 ? 8 : -2), isLeft ? 1 : -1];
  return line(`M${round(x)} ${round(y)}q${round(d * w * 0.2)} ${round(-h * 0.4)} ${round(d * w * 0.44)} ${round(-h * 0.08)}q${round(d * w * 0.1)} ${round(h * 0.34)} ${round(-d * w * 0.1)} ${round(h * 0.26)}`, 8, FOLD_LINE);
}

const MARK_ICONS = {
  correct: '<path d="M6 12.500l4 4 8-9"/>',
  misconception: '<path d="M4.500 13q3.700-7 7.500-1t7.500-1"/>',
  unclear: '<path d="M8.700 9a3.300 3.300 0 1 1 4.800 3q-1.500.8-1.500 2.300M12 17.800v.1"/>',
  missing: '<path d="M12 12v.1" stroke-width="4"/>',
};
const markIcon = (state) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round">${MARK_ICONS[state]}</svg>`;

let minds = 0;

// Puts a big Wobble in an element. show() takes { ideas: [{ id, name, side, state, about }], mood, onPick }.
function mindOn(box) {
  const id = `mind${++minds}`;
  let before = {};
  let shown = "";
  box.classList.add("mind");
  box.innerHTML = '<div class="mind-art"></div><ul class="mind-names"></ul>';
  const [art, names] = box.children;

  function draw(ideas, mood) {
    const { outline, folds, chin, crackLine, height } = plan(ideas.length);
    const armsUp = ["ringing", "excited", "clicking", "celebrating"].includes(mood);
    const fy = chin + 90;
    const bandTop = (TOP - 84 - 0.25 * (fy - 60)) / 0.75;
    const band = `M46 ${fy - 60}C-70 ${round(bandTop)} 710 ${round(bandTop)} 594 ${fy - 60}`;
    const arm = (right) =>
      `<g class="arm" transform="${right ? "translate(640) scale(-1 1)" : ""}">${line(armsUp || right ? `M112 ${chin + 104}Q14 ${chin + 150} 2 ${chin + 62}` : `M112 ${chin + 104}Q32 ${chin + 116} 14 ${chin + 166}`, 14)}${oval(armsUp || right ? 1 : 12, armsUp || right ? chin + 56 : chin + 170, 17, 21, INK)}</g>`;
    const painted = folds.map((fold, i) => {
      const state = ideas[i]?.state || "sealed"; // a spare fold is just brain
      const { fill, shade, edge } = STATES[state];
      const changed = ideas[i] && before[ideas[i].id] && before[ideas[i].id] !== state;
      const width = fold.right - fold.left;
      const dash = { missing: "16 13", unclear: "2 15" }[state];
      const inner = state === "sealed" ? "" : `<path d="${fold.shape}" stroke="${edge}" stroke-width="${state === "correct" ? 17 : 19}" ${dash ? `stroke-dasharray="${dash}"` : ""} opacity="${state === "missing" ? 0.55 : 0.8}"/>`;
      return `<clipPath id="${id}f${i}"><path d="${fold.shape}"/></clipPath><g class="fold ${state} ${changed ? "changed" : ""}"><g clip-path="url(#${id}f${i})">
        <path d="${fold.shape}" fill="${shade}" stroke="none"/><path d="${fold.shape}" fill="${fill}" stroke="none" transform="translate(0 -9)"/>${inner}
        ${line(`M${round(fold.isLeft ? fold.left + 8 : fold.right - 58)} ${round(fold.from + (fold.order % 2 ? 11 : 9))}q22 -10 48 -4`, 8, "#ffffff99")}</g>
        ${state === "sealed" ? curl(fold) : ""}${steadiness(state, round(fold.left + 8), round(fold.to - 12), Math.min(width - 24, 128))}</g>`;
    }).join("");
    const chinShade = `M40 ${chin + 72}Q96 ${chin + 160} 160 ${chin + 138}Q220 ${chin + 184} 262 ${chin + 158}Q320 ${chin + 190} 378 ${chin + 158}Q420 ${chin + 184} 480 ${chin + 138}Q544 ${chin + 160} 600 ${chin + 72}V${chin + 260}H40Z`;
    art.innerHTML = svg(
      oval(320, height - 12, 170, 12, "#39204126") +
        `<g class="actor ${mood}">` +
        line(`M262 ${chin + 170}Q256 ${chin + 236} 206 ${chin + 232}M378 ${chin + 170}Q384 ${chin + 236} 434 ${chin + 234}`, 16) +
        oval(202, chin + 232, 27, 17, INK) + oval(440, chin + 234, 27, 17, INK) +
        arm(false) + arm(true) + line(band, 30) + line(band, 16, "#9664ff") +
        `<clipPath id="${id}"><path d="${outline}"/></clipPath>` +
        `<path d="${outline}" fill="${SKIN}" stroke-width="14"/>` +
        `<g clip-path="url(#${id})"><path d="${outline}" fill="${SKIN}" stroke="none"/><path d="${chinShade}" fill="#f47579" stroke="none"/>${painted}` +
        line(folds.map((fold) => fold.line).join("") + crackLine, 9, FOLD_LINE) + "</g>" +
        pad(0, -8, 46, fy - 12, 1.24) + pad(1, -8, 594, fy - 12, 1.24) +
        `<g transform="translate(${320 - 246 * 1.16} ${fy - 222 * 1.16}) scale(1.16)">${face(mood)}</g>` +
        (mood === "clicking" || mood === "celebrating" ? spark(618, TOP + 6, 26) + spark(16, TOP + 24, 20) + spark(640, chin + 6, 14, "#99efd2") : "") +
        (mood === "confused" ? line(`M612 ${TOP - 6}c0-40 62-28 40 2l-22 19m-4 20v1`, 11) : "") +
        (mood === "ringing" ? line(`M-22 ${fy - 70}q-26 34-14 70M662 ${fy - 70}q26 34 14 70`, 8) : "") +
        "</g>",
      `-50 0 740 ${height}`);
    box.style.setProperty("--ratio", `740 / ${height}`);

    names.replaceChildren();
    folds.forEach((fold, i) => {
      const idea = ideas[i];
      if (!idea || idea.state === "sealed") return;
      const item = document.createElement("li");
      item.className = idea.state;
      item.style.cssText = `left:${((fold.left + 50) / 740) * 100}%;width:${((fold.right - fold.left) / 740) * 100}%;top:${(fold.from / height) * 100}%;height:${((fold.to - fold.from - (idea.state === "missing" ? 0 : 14)) / height) * 100}%`;
      const button = document.createElement(idea.onPick ? "button" : "div");
      if (idea.onPick) {
        button.type = "button";
        button.onclick = idea.onPick;
      }
      button.className = "name";
      const mark = document.createElement("span");
      mark.className = "mark";
      mark.innerHTML = markIcon(idea.state);
      const words = document.createElement("span");
      words.className = "words";
      words.textContent = idea.name;
      if (idea.side) {
        const small = document.createElement("small");
        small.textContent = idea.side;
        words.append(small);
      }
      const hidden = document.createElement("span");
      hidden.className = "sr";
      hidden.textContent = `. ${STATES[idea.state].name}.`;
      button.append(mark, words, hidden);
      item.append(button);
      names.append(item);
    });
  }

  return {
    show({ ideas, mood = "idle" }) {
      const key = JSON.stringify([ideas.map((i) => [i.id, i.name, i.side, i.state, !!i.onPick])]);
      if (key === shown) return this.feel(mood); // only the face changes, so the names keep their focus
      draw(ideas, mood);
      shown = key;
      before = Object.fromEntries(ideas.map((i) => [i.id, i.state]));
      this.last = { ideas, mood };
    },
    feel(mood) {
      if (!this.last || this.last.mood === mood) return;
      const held = names.contains(document.activeElement) ? [...names.querySelectorAll("button")].indexOf(document.activeElement) : -1;
      before = Object.fromEntries(this.last.ideas.map((i) => [i.id, i.state]));
      draw(this.last.ideas, mood);
      this.last.mood = mood;
      if (held >= 0) names.querySelectorAll("button")[held]?.focus({ preventScroll: true });
    },
    poke() {
      box.classList.remove("poked");
      void box.offsetWidth; // so the wobble starts again
      box.classList.add("poked");
    },
  };
}

if (typeof module !== "undefined") module.exports = { wobble, LOGO, MOODS, plan, STATES };
