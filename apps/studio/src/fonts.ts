/** Google Fonts the Style panel offers. */
export const GFONTS = ["Inter","Geist","Roboto","Open Sans","Lato","Montserrat","Poppins","Raleway","Nunito","Work Sans","DM Sans","Manrope","Plus Jakarta Sans","Outfit","Figtree","Sora","Onest","Space Grotesk","Bricolage Grotesque","Syne","Unbounded","Lexend","Urbanist","Rubik","Karla","Archivo","Barlow","Instrument Sans","IBM Plex Sans","Fira Sans","Source Sans 3","Josefin Sans","Quicksand","Comfortaa","Fredoka","Baloo 2","Oswald","Bebas Neue","Anton","Archivo Black","Righteous","Fraunces","Playfair Display","DM Serif Display","Instrument Serif","Lora","Merriweather","EB Garamond","Cormorant Garamond","Libre Baskerville","Crimson Pro","Source Serif 4","IBM Plex Serif","Bitter","Abril Fatface","JetBrains Mono","IBM Plex Mono","Space Mono","Caveat","Kalam","Permanent Marker","Pacifico","Press Start 2P","Silkscreen"];

/** Fonts the page head already loads. */
const loaded = new Set(["Geist", "Inter", "Bricolage Grotesque", "Fraunces", "DM Sans", "Space Grotesk", "Syne", "Manrope"]);
const previewed = new Set<string>();
const fam = (n: string): string => encodeURIComponent(n).replace(/%20/g, "+");

function addLink(href: string): void {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = href;
  document.head.appendChild(l);
}

/** Loads a Google Font once. */
export function ensureFont(name: string): void {
  name = String(name).replace(/['"]/g, "").trim();
  if (!name || loaded.has(name)) return;
  loaded.add(name);
  addLink(`https://fonts.googleapis.com/css2?family=${fam(name)}&display=swap`);
  addLink(`https://fonts.googleapis.com/css2?family=${fam(name)}:wght@500;600;700;800&display=swap`);
}

/** Loads just the glyphs of each font's own name, so the font picker can show them. */
export function previewFonts(): void {
  for (const f of GFONTS) {
    if (loaded.has(f) || previewed.has(f)) continue;
    previewed.add(f);
    addLink(`https://fonts.googleapis.com/css2?family=${fam(f)}&text=${encodeURIComponent(f)}&display=swap`);
  }
}
