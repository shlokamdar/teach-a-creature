// Original drawings. Each part has a class, so style.css can animate it.
const eye = (x, y, r = 6) =>
  `<g class="eye"><circle cx="${x}" cy="${y}" r="${r}" fill="#12312c"/><circle cx="${x + r / 3}" cy="${y - r / 3}" r="${r / 3.2}" fill="#fff"/></g>`;

const ART = {
  duck: `
    <ellipse class="ripple" cx="118" cy="188" rx="98" ry="13" fill="#9fd0d8"/>
    <ellipse class="ripple late" cx="118" cy="190" rx="70" ry="8" fill="#c7e5ea"/>
    <g class="body">
      <path d="M28 112c9-9 20-2 28 9 9 12 28 9 42 1l58-14c34 0 52 16 52 40 0 32-38 45-86 45-52 0-98-22-94-81z" fill="#f6c22d"/>
      <path class="wing" d="M76 146c14-14 48-14 64 2-4 25-52 30-64-2z" fill="#e2a516"/>
      <g class="head">
        <path class="jaw" d="M186 90c10 5 22 4 28 0-4 13-20 15-31 7z" fill="#cf5a17"/>
        <circle cx="152" cy="78" r="43" fill="#f6c22d"/>
        <path d="M184 76c15-7 32-1 36 8-10 7-26 9-37 6z" fill="#ee7a25"/>
        ${eye(165, 66, 7)}
        <path d="M150 34c-2-12 8-18 14-14-6 4-6 10-4 16z" fill="#f6c22d"/>
      </g>
    </g>`,

  alien: `
    <ellipse cx="120" cy="202" rx="62" ry="8" fill="#12312c" opacity=".12"/>
    <g class="body">
      <g fill="#6d58bd"><rect x="80" y="172" width="20" height="30" rx="10"/><rect x="110" y="176" width="20" height="28" rx="10"/><rect x="140" y="172" width="20" height="30" rx="10"/></g>
      <path class="arm" d="M176 142c18-2 26-14 28-28" fill="none" stroke="#8672d6" stroke-width="13" stroke-linecap="round"/>
      <path d="M64 142c-16 2-22 14-22 26" fill="none" stroke="#8672d6" stroke-width="13" stroke-linecap="round"/>
      <g class="stalk"><path d="M100 108C98 88 92 76 84 62" fill="none" stroke="#8672d6" stroke-width="13" stroke-linecap="round"/><circle cx="82" cy="54" r="22" fill="#fff" stroke="#8672d6" stroke-width="7"/>${eye(86, 54, 9)}</g>
      <g class="stalk late"><path d="M142 108c4-24 10-38 18-54" fill="none" stroke="#8672d6" stroke-width="13" stroke-linecap="round"/><circle cx="162" cy="42" r="25" fill="#fff" stroke="#8672d6" stroke-width="7"/>${eye(166, 43, 11)}</g>
      <path d="M120 94c40 0 62 28 62 60 0 26-24 36-62 36s-62-10-62-36c0-32 22-60 62-60z" fill="#8672d6"/>
      <g fill="#a797ea"><circle cx="80" cy="150" r="8"/><circle cx="94" cy="168" r="5"/><circle cx="160" cy="132" r="7"/></g>
      <path class="smile" d="M104 142c8 9 24 9 32 0" fill="none" stroke="#2c2157" stroke-width="5" stroke-linecap="round"/>
      <ellipse class="mouth" cx="120" cy="146" rx="13" ry="10" fill="#2c2157"/>
    </g>`,

  goose: `
    <ellipse cx="112" cy="205" rx="66" ry="7" fill="#12312c" opacity=".12"/>
    <g stroke="#e8862e" stroke-width="7" stroke-linecap="round" fill="none"><path d="M96 180v20h14M124 180v20h14"/></g>
    <g class="body">
      <path d="M22 128c14 6 30 0 46-6 34-10 84-6 92 22 6 26-24 42-62 42-44 0-74-24-76-58z" fill="#fff"/>
      <path class="wing" d="M56 142c18-12 56-10 70 8-12 22-56 20-70-8z" fill="#d3dee2"/>
      <g class="head">
        <path d="M142 150c18-22 12-56 12-92" fill="none" stroke="#fff" stroke-width="30" stroke-linecap="round"/>
        <path class="jaw" d="M178 58l34 2c-8 9-22 12-34 6z" fill="#c4661a"/>
        <ellipse cx="162" cy="46" rx="29" ry="24" fill="#fff"/>
        <path d="M184 36c14 2 28 10 32 20-12 4-24 4-34 2z" fill="#e8862e"/>
        ${eye(171, 42, 6)}
        <path class="brow" d="M160 28l20 6" stroke="#12312c" stroke-width="5" stroke-linecap="round"/>
      </g>
    </g>`,

  sloth: `
    <g class="swing">
      <path d="M12 26c50-8 160-8 216 2" fill="none" stroke="#6f4f34" stroke-width="15" stroke-linecap="round"/>
      <path d="M196 22c6-14 20-18 30-14-4 12-14 20-30 14z" fill="#5d9a55"/>
      <path d="M40 28c-4 14-16 20-26 18 2-12 10-20 26-18z" fill="#5d9a55"/>
      <g fill="none" stroke="#94775b" stroke-width="25" stroke-linecap="round"><path d="M86 128C66 100 64 66 72 34"/><path d="M154 128c20-28 22-62 14-94"/></g>
      <g stroke="#f0e6d2" stroke-width="5" stroke-linecap="round"><path d="M64 20v14M73 18v14M82 18v14M158 18v14M167 18v14M176 20v14"/></g>
      <g class="body">
        <ellipse cx="120" cy="152" rx="50" ry="48" fill="#94775b"/>
        <ellipse cx="120" cy="164" rx="30" ry="30" fill="#b89d7e"/>
        <g class="head">
          <circle cx="120" cy="96" r="43" fill="#a4866a"/>
          <ellipse cx="120" cy="102" rx="34" ry="29" fill="#efdfc4"/>
          <g fill="#6f543d"><ellipse cx="101" cy="98" rx="14" ry="9" transform="rotate(24 101 98)"/><ellipse cx="139" cy="98" rx="14" ry="9" transform="rotate(-24 139 98)"/></g>
          ${eye(104, 97, 6)}${eye(136, 97, 6)}
          <g class="lids" fill="#6f543d"><rect x="95" y="87" width="18" height="9" rx="3"/><rect x="127" y="87" width="18" height="9" rx="3"/></g>
          <ellipse cx="120" cy="106" rx="7" ry="5" fill="#3b2a1d"/>
          <path class="smile" d="M108 116c7 7 17 7 24 0" fill="none" stroke="#3b2a1d" stroke-width="4" stroke-linecap="round"/>
          <ellipse class="mouth" cx="120" cy="118" rx="9" ry="6" fill="#3b2a1d"/>
        </g>
      </g>
    </g>`,

  intern: `
    <g class="body">
      <path d="M36 206c0-38 30-56 84-56s84 18 84 56z" fill="#e4633f"/>
      <path d="M96 150l24 30 24-30-24-8z" fill="#fff"/>
      <path d="M92 151l27 42M148 151l-27 42" stroke="#0d5c4d" stroke-width="6" fill="none"/>
      <rect x="104" y="186" width="32" height="22" rx="4" fill="#fff"/><rect x="109" y="191" width="9" height="11" rx="2" fill="#e4633f"/><path d="M122 193h9M122 199h7" stroke="#48645e" stroke-width="2.5"/>
      <g class="head">
        <rect x="106" y="120" width="28" height="34" rx="12" fill="#a96f48"/>
        <path d="M66 88c-6-46 24-70 56-68 36 0 60 26 52 72-2 16-8 30-14 36H78c-6-8-10-22-12-40z" fill="#2b1d18"/>
        <ellipse cx="120" cy="92" rx="42" ry="44" fill="#bd8157"/>
        <path d="M78 82c4-30 24-40 44-40 24 0 38 14 40 38-20-2-34-8-46-20-8 12-20 20-38 22z" fill="#2b1d18"/>
        ${eye(104, 94, 6)}${eye(138, 94, 6)}
        <path class="brow" d="M95 80c5-4 11-4 16-1M130 79c5-3 11-3 16 1" stroke="#2b1d18" stroke-width="4" stroke-linecap="round" fill="none"/>
        <path class="smile" d="M108 114c7 8 19 8 26 0" fill="none" stroke="#5a2c1b" stroke-width="4.5" stroke-linecap="round"/>
        <ellipse class="mouth" cx="121" cy="117" rx="10" ry="7.5" fill="#5a2c1b"/>
        <path class="pencil" d="M160 74l28-22 6 8-28 22-9 2z" fill="#f6c22d"/>
      </g>
      <g class="arm"><rect x="160" y="156" width="44" height="50" rx="5" transform="rotate(8 182 180)" fill="#fff"/><path d="M170 170l24 3M168 180l24 3M167 190l16 2" stroke="#a9cbc1" stroke-width="3" stroke-linecap="round"/></g>
    </g>`,
};

const drawCreature = (id) => `<svg class="creature ${id}" viewBox="0 0 240 212" aria-hidden="true">${ART[id]}</svg>`;
