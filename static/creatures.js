// A portrait and a wide lesson pose share the same eyes, hands and expressions.
const paints = {
  duck: ["#ffdb39", "#ffb523", "#fff1ac"],
  alien: ["#9ce875", "#63c765", "#daf6cc"],
  goose: ["#fffefa", "#dfe6ef", "#d9edff"],
  sloth: ["#bc835c", "#976046", "#ffddcb"],
  intern: ["#ffc899", "#f79a73", "#e4dcff"],
};
function drawCreature(id, wide = false, extra = 0) {
  const [skin, shade, bg] = paints[id] || paints.duck;
  const circle = (x, y, r, fill) =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  const both = (f) =>
    [1, -1].map((s) => `<g transform="scale(${s} 1)">${f}</g>`).join("");
  const eyes =
    both(`<g class="eye" stroke="none">${circle(31, 0, id === "alien" ? 15 : 9, "#202033")}${circle(28, -3, 3, "white")}${circle(34, 3, 1.4, "white")}</g>
 <ellipse cx="46" cy="13" rx="10" ry="5.6" stroke="none" fill="#ff8376" opacity=".8"/>`);
  const mouth =
    '<path class="jaw" d="M-12 10Q0 18 12 10Q10 30 0 29Q-10 30-12 10Z" fill="#fb7980"/>';
  const bills = `<g fill="#ff862c"><path class="jaw" d="M-20 15Q0 47 20 15Z"/><path d="M-25 12Q-23 7-14 6Q0 -6 14 6Q28 8 25 14Q21 20 0 20Q-28 20-25 12Z"/><path stroke-width="3" d="M-5 8h.1M5 8h.1"/></g>`;
  const faces = {
    duck: eyes + bills,
    alien: eyes + mouth,
    goose: eyes + bills + '<path d="M-42 -18l17 7M42 -18l-17 7" fill="none"/>',
    sloth:
      '<ellipse rx="63" ry="42" cy="4" fill="#ffe4b9" stroke="none"/>' +
      both(
        '<path d="M20 -11Q34 -22 52 -7L60 13Q58 28 43 33L20 13Q10 2 20 -11" stroke="none" fill="#84503d"/>',
      ) +
      eyes +
      '<path d="M-10 4Q0 -1 10 4Q0 20-10 4" fill="#202033"/><path d="M-11 16Q0 26 11 16" fill="none"/>',
    intern:
      eyes +
      both('<circle cx="31" r="22" fill="none"/><path d="M53 -4L67 -9"/>') +
      '<path d="M-9 -3Q0 -8 9 -3" fill="none"/>' +
      mouth,
  };
  const tops = {
    duck: '<path d="M-17 4Q-42 -27 -13 -15Q-5 -36 10 -26Q18 -21 9 -14Q37 -23 16 4" />',
    goose: '<path d="M-18 4L-27 -16L-8 -9L-6 -24L13 -9L26 -15L18 4"/>',
    alien: both('<path d="M35 11L48 -14"/>' + circle(48, -14, 10, "#b5fa85")),
    sloth: "",
    intern:
      '<path fill="#483140" d="M-66 55Q-85 12 -56 9Q-43 -15 -15 -9Q7 -28 22 -12Q51 -22 55 2Q84 7 65 55L51 29Q13 37 -10 18Q-20 38 -53 34Z"/>',
  };
  const shape = wide
    ? `M-252 ${198 + extra}V146Q-252 17 -116 17H116Q252 17 252 146V${198 + extra}q-1 62 -81 62H-171q-80 0 -81 -62Z`
    : "M-71 75C-71 -20 71 -20 71 75Q82 135 0 135Q-82 135 -71 75Z";
  const dx = wide ? 206 : 55,
    y = wide ? 247 + extra : 121;
  return `<svg viewBox="${wide ? `-270 -14 540 ${295 + extra}` : "-101 -40 202 202"}" aria-hidden="true" stroke="#222235" stroke-width="${wide ? 4 : 4.5}" stroke-linejoin="round" stroke-linecap="round" fill="${skin}">
 ${wide ? '<ellipse cy="' + (260 + extra) + '" rx="254" ry="13" fill="#252341" opacity=".12" stroke="none"/>' : circle(0, 61, 94, bg).replace("<circle", '<circle stroke="none"')}
 <g class="portrait">
 <path d="${shape}"/>
 ${wide ? '<path transform="translate(0 ' + extra + ')" d="M-248 199Q-228 243 -164 243H164Q228 243 248 199Q248 258 170 258H-170Q-248 258 -248 199" fill="' + shade + '" stroke="none"/>' : '<path d="M-68 81Q-48 138 68 81Q70 133 0 133Q-72 133-68 81" stroke="none" fill="' + shade + '"/>'}
 <g transform="translate(0 ${wide ? 18 : 4})">${tops[id]}</g>
 ${id === "intern" ? "" : '<path d="M-47 36q4 -9 14 -13" transform="translate(' + (wide ? "-135 22" : "0 0") + ')" stroke="white" opacity=".68" stroke-width="8"/>'}
 <g transform="translate(0 ${wide ? 185 + extra : 68}) scale(${wide ? 1.74 : 1})">${faces[id]}</g>
 ${both(`<g transform="translate(${dx} ${y}) rotate(-24)"><ellipse rx="22" ry="15"/><path d="M-16 1Q0 14 19 -1Q15 14 0 13Q-16 13-16 1" fill="${shade}" stroke="none"/></g>`)}
 </g></svg>`;
}
