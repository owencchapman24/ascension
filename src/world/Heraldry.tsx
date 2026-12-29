import type { StewardStyle } from "../platform/client";

export const colors = {
  tide: { dark: "#123e51", mid: "#307378", light: "#a6d4bd" },
  clay: { dark: "#682e31", mid: "#b65537", light: "#f6b873" },
  pine: { dark: "#173f36", mid: "#46725d", light: "#c7d684" },
};
const paper = "#fff2ce";
const gold = "#f5bf64";

export function Emblem({ emblem, palette }: Pick<StewardStyle, "emblem" | "palette">) {
  const { dark, mid, light } = colors[palette];
  return <svg aria-hidden="true" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="49" fill={dark} />
    <circle cx="50" cy="50" r="45" stroke={gold} strokeWidth="1.5" fill="none" />
    <circle cx="50" cy="50" r="38" fill={mid} />
    <circle cx="50" cy="50" r="32" fill={light} />
    <path d="M10 50l4-4 4 4-4 4zM82 50l4-4 4 4-4 4zM46 14l4-4 4 4-4 4z" fill={gold} />
    {emblem === "heron" && <g>
      <circle cx="65" cy="39" r="15" fill={gold} />
      <path d="M16 75q27-8 41-4t26-5q-11 23-33 23T16 75" fill={dark} />
      <path d="M17 77Q36 47 57 59C65 49 20 53 33 31Q39 21 54 24L41 14Q53 13 62 26L58 35Q42 31 45 38C48 43 83 45 72 67Q63 81 38 77L24 84 35 73Z" fill={paper} stroke={dark} strokeWidth="2" strokeLinejoin="round" />
      <path d="M55 32L83 40 58 26Z" fill="#cf7438" stroke={dark} strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M25 73Q40 53 60 62L47 66 54 68 35 73 47 64Z" fill={mid} />
      <path d="M53 26Q34 25 22 35Q34 19 54 24" fill={dark} />
      <circle cx="52" cy="28" r="2.5" fill={dark} />
    </g>}
    {emblem === "fox" && <g strokeLinejoin="round">
      <path d="M50 34Q39 32 34 36L18 22 23 53 17 63Q32 64 50 83Q68 64 83 63L77 53 82 22 66 36Q61 32 50 34Z" fill="#ce643a" stroke={dark} strokeWidth="2.5" />
      <path d="M50 81L46 70 39 53 20 59 31 61 25 63 40 72Z M50 81L54 70 61 53 80 59 69 61 75 63 60 72Z" fill={paper} />
      <path d="M23 30L34 40 27 48Z M77 30L66 40 73 48Z M30 50L44 55 42 59Z M70 50L56 55 58 59Z M43 70Q50 66 57 70L50 79Z" fill={dark} />
      <path d="M50 37L54 48 50 61 46 48Z" fill={gold} />
    </g>}
    {emblem === "owl" && <g>
      <path d="M49 33L21 21 24 41Q15 74 50 87Q85 74 76 41L79 21Z" fill={dark} stroke={dark} strokeWidth="2" />
      <path d="M26 32L50 45 74 32Q84 59 64 63L50 76 36 63Q16 59 26 32Z" fill={paper} />
      <path d="M37 65L50 72 63 65 50 80Z" fill={mid} />
      {[37,63].map(x => <g key={x}><circle cx={x} cy="49" r="10" fill={gold} /><circle cx={x} cy="49" r="6" fill={dark} /><circle cx={x-2} cy="47" r="2" fill="white" /></g>)}
      <path d="M44 57L50 50 56 57 50 67Z" fill="#d47731" />
      <path d="M45 34L50 28 55 34 50 40Z" fill={gold} />
    </g>}
  </svg>;
}

export function Crest({ crest, palette }: Pick<StewardStyle, "crest" | "palette">) {
  const { dark, mid, light } = colors[palette];
  return <svg aria-hidden="true" viewBox="0 0 100 100">
    <path fill={dark} d="M9 10Q29 14 50 2Q71 14 91 10L89 50Q86 80 50 98Q14 80 11 50Z" />
    <path fill={mid} stroke={gold} strokeWidth="2.5" d="M15 16Q32 19 50 9Q68 19 85 16L83 50Q80 77 50 91Q20 77 17 50Z" />
    <path fill={dark} d="M21 21Q34 23 50 15Q66 23 79 21L77 48Q76 52 74 55H26Q23 51 23 48Z" />
    <path fill={light} d="M23 58q6-4 13 0t14 0 14 0 13 0l-2 5q-5-4-11-1t-14 0-14 0-11 1Zm7 10q6-4 13 0t14 0 13 0l-5 5q-5-2-8 0t-14 0-8 0Z" />
    <path d="M45 79L50 75 55 79 50 84Z" fill={gold} />
    {crest === "beacon" && <>
      <path d="M43 39H57L61 55H39Z M39 36H61V40H39Z M40 27L50 18 60 27Z" fill={paper} />
      <path d="M43 28H57V35H43Z M39 31L25 24V38Z M61 31L75 24V38Z" fill={gold} />
      <path d="M47 55V49A3 3 0 0 1 53 49V55Z" fill={dark} />
    </>}
    {crest === "bridge" && <>
      <circle cx="50" cy="32" r="10" fill={gold} />
      <path fill={paper} stroke={dark} strokeWidth="2" d="M23 55V38Q50 29 77 38V55H69Q67 44 62 55H59Q50 31 41 55H38Q33 44 31 55Z" />
      <path fill="none" stroke={dark} strokeWidth="2" d="M23 42Q50 33 77 42" />
    </>}
    {crest === "star" && <>
      <path fill={paper} d="M50 16L54 30 65 22 58 33 76 37 58 41 65 52 54 44 50 56 46 44 35 52 42 41 24 37 42 33 35 22 46 30Z" />
      <circle cx="50" cy="37" r="6" fill={gold} stroke={dark} strokeWidth="2" />
    </>}
  </svg>;
}
