import type { Keepsake } from "./discoveries";

const ink = "#263f42";
const cream = "#fff1cd";
const brass = "#e4a74d";

export function Portrait({ cartographer }: { cartographer: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 92 100">
    <path fill={cartographer ? "#c2d8c6" : "#f3d59c"} d="M3 97V46A43 43 0 0 1 89 46V97Z" />
    <circle fill={cream} cx="26" cy="34" r="14" />
    {cartographer ? <>
      <path fill={ink} d="M15 93C7 74 28 70 18 49C5 27 29 8 51 12Q79 15 70 54Q76 73 85 95Z" />
      <path fill="#964d30" d="M36 47L57 51 58 74 37 81 29 71Z" />
      <path fill="#76402a" d="M35 48H58V69Q49 70 34 56Z" />
      <path fill="#c4784b" d="M32 43Q38 42 44 28Q57 38 69 35L68 45 72 50 67 52Q67 66 56 65Q39 62 36 51C25 56 24 38 32 43Z" />
      <path fill={brass} d="M20 32Q41 13 69 23L67 18Q44 6 21 23L15 16 16 26 10 31Z" />
      <circle cx="32" cy="53" r="4.5" fill={brass} />
      <path fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" d="M45 40l8-1m8 0 5 1M58 56q2 2 5 0" />
      <g fill={ink}><circle cx="51" cy="45" r="1.9" /><circle cx="64" cy="45" r="1.9" /></g>
      <path fill="#287065" d="M4 97Q5 77 29 68L45 82 58 71Q86 77 88 97Z" />
      <path fill={cream} d="M29 65L45 80 58 68 65 75 46 92 21 73Z" />
      <path fill="none" stroke="#b0763f" strokeWidth="6" d="M19 74L54 97" />
      <path fill={cream} stroke="#b0763f" d="M29 97L18 60Q17 56 25 54T34 56L47 97Z" />
      <path stroke="#b0763f" fill="none" strokeWidth="1.5" d="M20 60q14-1 11-4-5-1-8 2M23 77l16-5" />
    </> : <>
      <path fill="#b96541" d="M3 97Q8 76 29 70L65 67Q88 82 89 97Z" />
      <path fill={ink} d="M17 45Q9 13 44 14Q76 10 75 43L69 62 27 61Z" />
      <path fill="#dc9361" d="M22 34L68 36 67 42Q79 41 70 53H65L61 70 31 64 23 53 17 51 22 43Z" />
      <path fill="#ece0c2" d="M23 52L39 49Q57 51 60 40H65L64 63Q56 82 32 80Q20 73 23 52Z" />
      <path fill="#fff3d6" d="M39 49Q24 45 19 58L37 55 51 60Q50 53 39 49Z" />
      <path fill="#306a6b" d="M8 38Q17 10 49 10Q71 10 78 36L68 38Q46 32 8 38Z" />
      <path fill={ink} d="M12 31Q41 21 76 27L80 38Q47 32 12 40Z" />
      <path fill="none" stroke={ink} strokeWidth="2.5" strokeLinecap="round" d="M24 44q3-3 6-1m11 0q4-3 7 0M32 58q3 3 7 0" />
      <path fill="none" stroke="#bcaa87" strokeWidth="2" d="M33 65l4 8m12-10-3 9m13-17-4 9" />
      <path fill={ink} d="M14 78L30 87 19 97H75L64 86 78 77 66 65Q49 87 24 72Z" />
      <path fill={brass} d="M20 77Q44 88 68 71L73 79 58 85 63 97H50L47 89Q27 92 17 82Z" />
    </>}
    <path d="M3 97V46A43 43 0 0 1 89 46V97Z" fill="none" stroke={ink} strokeWidth="2.5" />
  </svg>;
}

export function ObjectArt({ object }: { object: Keepsake }) {
  return <svg aria-hidden="true" viewBox="0 0 86 86" stroke={ink} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
    <circle cx="43" cy="43" r="39" stroke="none" fill="#eee6cd" />
    <ellipse cx="43" cy="72" rx="24" ry="3" fill="#b4ae8d" stroke="none" />
    {object === "ruler" && <g transform="rotate(24 43 43)">
      <rect x="34" y="8" width="17" height="69" rx="4" fill={brass} />
      <path d="M39 12L39 72" stroke={cream} />
      <path d="M51 24H42M51 32H46M51 40H42M51 48H46M51 56H42M51 64H46M39 17C24 28 20 13 25 9S36 14 39 17Z" fill="none" />
    </g>}
    {object === "chart" && <g transform="rotate(-11 43 43)">
      <path d="M10 23L32 16 53 23 75 16V62L53 69 32 62 10 69Z" fill={cream} />
      <path d="M32 16L53 23V69L32 62Z" fill="#e2cb95" />
      <path d="M11 36Q28 37 32 47C44 74 49 33 75 31" stroke="#487f82" strokeWidth="4" fill="none" />
      <path d="M19 58Q48 17 64 52" strokeDasharray="2 5" fill="none" />
      <path d="M60 47L68 55M68 47L60 55" stroke="#a44c33" />
    </g>}
    {object === "lamp" && <>
      <circle cx="43" cy="19" r="10" fill="none" />
      <path d="M22 32H64L59 63H27Z" fill="#fed37e" />
      <path d="M37 55Q31 49 43 35Q44 40 49 45T47 55Z" fill={cream} stroke="#bc6727" />
      <path d="M17 33L39 18H47L69 33Z M27 62H59L64 70H22Z" fill="#376c67" />
      <path d="M31 34L34 61M55 34L52 61" />
    </>}
    {object === "stone_causeway" && <>
      <path d="M33 42Q20 21 36 10Q52 6 49 25L52 43Z" fill="#924831" />
      <ellipse cx="43" cy="48" rx="27" ry="24" fill="#b47639" />
      <ellipse cx="43" cy="51" rx="26" ry="22" fill={brass} />
      <path d="M22 59V47Q43 32 64 47V59H54C53 43 33 43 32 59Z" fill={cream} />
    </>}
    {object === "river_compact" && <>
      <circle cx="43" cy="44" r="28" fill={brass} />
      <circle cx="43" cy="44" r="18" fill="#e6dfc6" />
      <path d="M31 23Q43 15 55 23M31 65Q43 73 55 65" fill="none" stroke={cream} />
      <path d="M10 44L20 33 30 44 20 55ZM56 44L66 33 76 44 66 55Z" fill="#397b79" />
    </>}
    {object === "beacon_mesh" && <>
      <path fill="#20545c" d="M21 17H64V54L43 72 21 54Z" />
      <path fill="none" stroke={brass} d="M27 17V51L43 64 58 51V17M34 41L46 29 52 45Z" />
      <g stroke="none" fill={cream}><circle cx="34" cy="41" r="3.5" /><circle cx="46" cy="29" r="3.5" /><circle cx="52" cy="45" r="3.5" /></g>
      <rect fill={brass} x="12" y="11" width="61" height="7" rx="3" />
    </>}
  </svg>;
}
