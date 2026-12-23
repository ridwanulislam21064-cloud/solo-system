/**
 * Dynamic SVG Frame Ornaments per Rank Tier
 * Renders distinct corner crests & header accents for all 10 ranks.
 */
function buildCornerSvg(ornamentType) {
  switch (ornamentType) {
    case 'rivets': // E-Rank: heavy rusty iron bolts/rivets
      return `<svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 34V6L6 2H34" stroke="currentColor" stroke-width="2.5"/>
        <circle cx="11" cy="11" r="3.5" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="1.5"/>
        <line x1="9" y1="9" x2="13" y2="13" stroke="currentColor" stroke-width="1.2"/>
      </svg>`;

    case 'steel': // D-Rank: forged beveled dark steel corners
      return `<svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 34V10L10 2H34" stroke="currentColor" stroke-width="2.2"/>
        <path d="M7 26V12L12 7H26" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.65"/>
        <rect x="9" y="9" width="4" height="4" fill="currentColor" fill-opacity="0.6"/>
      </svg>`;

    case 'tech': // C-Rank: brushed metallic alloy sharp cyan-teal brackets
      return `<svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 34V8L8 2H34" stroke="currentColor" stroke-width="2"/>
        <path d="M2 20H8L12 16V8" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.7"/>
        <polygon points="4,4 11,4 4,11" fill="currentColor" fill-opacity="0.5"/>
      </svg>`;

    case 'cobalt': // B-Rank: polished cobalt crisp geometric corners
      return `<svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 34V6L6 2H34" stroke="currentColor" stroke-width="2"/>
        <path d="M8 30V11L11 8H30" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.75"/>
        <polygon points="8,8 16,8 8,16" fill="currentColor"/>
      </svg>`;

    case 'indigo': // A-Rank: reinforced electric-blue & indigo double frame
      return `<svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 34V4H34" stroke="currentColor" stroke-width="2.2"/>
        <path d="M7 29V9H29" stroke="currentColor" stroke-width="1.3" stroke-opacity="0.8"/>
        <path d="M2 16L16 2" stroke="currentColor" stroke-width="1.4"/>
        <circle cx="11" cy="11" r="2.2" fill="currentColor"/>
      </svg>`;

    case 's_razor': // S-Rank: Shadow Awakening razor-sharp glowing wings
      return `<svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 38V3H38" stroke="currentColor" stroke-width="2"/>
        <path d="M2 3L14 15" stroke="currentColor" stroke-width="1.3" stroke-opacity="0.9"/>
        <path d="M7 28V8H28" stroke="currentColor" stroke-width="1" stroke-opacity="0.7"/>
        <polygon points="2,2 14,2 8,8 2,14" fill="currentColor"/>
      </svg>`;

    case 'seven_star': // 7-Star: radiant celestial 7-pointed star crest
      return `<svg viewBox="0 0 42 42" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 40V10L10 2H40" stroke="currentColor" stroke-width="2"/>
        <polygon points="15,4 17.2,10.2 23.5,8.6 19.3,13.6 24.4,17.8 18,17.4 17.4,23.8 14,18.4 8.2,21 11.4,15.5 6,12.5 12.2,11.6" fill="currentColor" fill-opacity="0.92"/>
      </svg>`;

    case 'monarch_sigil': // Monarch: Shadow Monarch obsidian-violet arcane rune crest
      return `<svg viewBox="0 0 42 42" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 40V6L6 2H40" stroke="currentColor" stroke-width="2.2"/>
        <path d="M10 32L10 10L32 10" stroke="currentColor" stroke-width="1.2" stroke-dasharray="4 2"/>
        <polygon points="14,6 22,14 14,22 6,14" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.28"/>
        <circle cx="14" cy="14" r="2.5" fill="currentColor"/>
      </svg>`;

    case 'ruler_halo': // Ruler: Divine sacred silver & gold halo arc
      return `<svg viewBox="0 0 42 42" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 40V12C2 6.5 6.5 2 12 2H40" stroke="currentColor" stroke-width="2"/>
        <circle cx="15" cy="15" r="8" stroke="currentColor" stroke-width="1.3" stroke-opacity="0.85"/>
        <path d="M15 4V26M4 15H26" stroke="currentColor" stroke-width="1.1" stroke-opacity="0.75"/>
        <circle cx="15" cy="15" r="2.6" fill="currentColor"/>
      </svg>`;

    case 'cosmic_crest': // One Above All: Transcendent crystalline sacred geometry crest
    default:
      return `<svg viewBox="0 0 46 46" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M2 44V8L8 2H44" stroke="currentColor" stroke-width="2"/>
        <circle cx="16" cy="16" r="10" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.85"/>
        <polygon points="16,6 24.6,21 7.4,21" stroke="currentColor" stroke-width="1.1" fill="none"/>
        <polygon points="16,26 24.6,11 7.4,11" stroke="currentColor" stroke-width="1.1" fill="none"/>
        <circle cx="16" cy="16" r="2.8" fill="currentColor"/>
      </svg>`;
  }
}

export function applyRankOrnaments(ornamentType) {
  const svgMarkup = buildCornerSvg(ornamentType);
  const corners = document.querySelectorAll('.frame-corner');
  corners.forEach((el) => {
    el.innerHTML = svgMarkup;
  });
}
