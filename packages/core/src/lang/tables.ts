// Generated from design/reference/griddle-type.js. Tables are copied, not retyped.
// Additions the reference makes with Object.assign are merged into one frozen object per table.
import type { Decls } from "../types";

/** Role colors of one palette. */
export interface RolePalette { sur: string; card: string; ink: string; mute: string; line: string; pri: string; onpri: string; acc: string; onacc: string }
/** A brand theme: fonts plus light and dark role palettes. */
export interface Theme { name: string; mode?: "light" | "dark"; disp: string; body: string; btn?: string; light: RolePalette; dark: RolePalette }

const freeze = <T extends object>(o: T): Readonly<T> => {
  for (const v of Object.values(o)) if (v && typeof v === "object") freeze(v);
  return Object.freeze(o);
};

/** The 12 brand themes. */
export const THEMES: Readonly<Record<string, Theme>> = freeze({
  "fern": {"name":"Fern","disp":"'Bricolage Grotesque'","body":"'Inter'","light":{"sur":"#F6F7F3","card":"#FFFFFF","ink":"#14201A","mute":"#66736B","line":"#DCE3DB","pri":"#1F5B45","onpri":"#FFFFFF","acc":"#E8754A","onacc":"#FFFFFF"},"dark":{"sur":"#0E1411","card":"#18211C","ink":"#E9F0EB","mute":"#93A39A","line":"#2A362F","pri":"#7CCFA9","onpri":"#0E1411","acc":"#FF936A","onacc":"#1A0D07"}},
  "ember": {"name":"Ember","disp":"'Fraunces'","body":"'DM Sans'","light":{"sur":"#FBF6F1","card":"#FFFFFF","ink":"#24160F","mute":"#7A6558","line":"#EADDD2","pri":"#C2410C","onpri":"#FFFFFF","acc":"#0F766E","onacc":"#FFFFFF"},"dark":{"sur":"#160F0B","card":"#221812","ink":"#F6EAE1","mute":"#B09A8C","line":"#3A2B21","pri":"#FB8A4C","onpri":"#160F0B","acc":"#5EEAD4","onacc":"#04201C"}},
  "tide": {"name":"Tide","disp":"'Space Grotesk'","body":"'Inter'","light":{"sur":"#F4F7FB","card":"#FFFFFF","ink":"#0F1A2B","mute":"#5E6B80","line":"#DCE3EE","pri":"#2754E6","onpri":"#FFFFFF","acc":"#E5A800","onacc":"#1A1400"},"dark":{"sur":"#0B1120","card":"#141C2F","ink":"#E6ECF7","mute":"#8C9AB3","line":"#243049","pri":"#7C9CFF","onpri":"#0B1120","acc":"#FFD34D","onacc":"#1A1400"}},
  "grape": {"name":"Grape","disp":"'Syne'","body":"'Manrope'","light":{"sur":"#FAF7FC","card":"#FFFFFF","ink":"#1E1328","mute":"#6F6380","line":"#E6DDEE","pri":"#6D28D9","onpri":"#FFFFFF","acc":"#DB2777","onacc":"#FFFFFF"},"dark":{"sur":"#120C18","card":"#1C1424","ink":"#F1EAF7","mute":"#A497B3","line":"#33283F","pri":"#B794FF","onpri":"#120C18","acc":"#FF6FB1","onacc":"#20061A"}},
  "plain": {"name":"Plain","mode":"light","disp":"'Inter'","body":"'Inter'","btn":"'Inter'","light":{"sur":"#FFFFFF","card":"#FFFFFF","ink":"#0A0A0A","mute":"#6B6B6F","line":"#E5E5E7","pri":"#111111","onpri":"#FFFFFF","acc":"#2563EB","onacc":"#FFFFFF"},"dark":{"sur":"#0A0A0A","card":"#161616","ink":"#F5F5F5","mute":"#A1A1A6","line":"#2A2A2D","pri":"#F5F5F5","onpri":"#0A0A0A","acc":"#60A5FA","onacc":"#0A0A0A"}},
  "midnight": {"name":"Midnight","mode":"dark","disp":"'Geist'","body":"'Geist'","light":{"sur":"#F5F6F8","card":"#FFFFFF","ink":"#0B0D12","mute":"#5F6573","line":"#E1E4EA","pri":"#3B5BFD","onpri":"#FFFFFF","acc":"#14B8A6","onacc":"#FFFFFF"},"dark":{"sur":"#07080B","card":"#111319","ink":"#ECEEF3","mute":"#8A90A0","line":"#22262F","pri":"#6E8BFF","onpri":"#07080B","acc":"#2DD4BF","onacc":"#04201C"}},
  "mono": {"name":"Mono","mode":"light","disp":"'IBM Plex Mono'","body":"'IBM Plex Sans'","btn":"'IBM Plex Mono'","light":{"sur":"#F2F2F0","card":"#FFFFFF","ink":"#111111","mute":"#6E6E6A","line":"#D6D6D2","pri":"#111111","onpri":"#F2F2F0","acc":"#FF4F00","onacc":"#FFFFFF"},"dark":{"sur":"#111111","card":"#1B1B1B","ink":"#EDEDEA","mute":"#8E8E89","line":"#2E2E2C","pri":"#EDEDEA","onpri":"#111111","acc":"#FF6A26","onacc":"#111111"}},
  "paper": {"name":"Paper","mode":"light","disp":"'Newsreader'","body":"'Source Serif 4'","btn":"'Inter'","light":{"sur":"#F7F3EA","card":"#FFFDF8","ink":"#2B2620","mute":"#7D7366","line":"#E4DCCB","pri":"#2B2620","onpri":"#F7F3EA","acc":"#B4532A","onacc":"#FFFFFF"},"dark":{"sur":"#1A1714","card":"#24201B","ink":"#EFE7DA","mute":"#A89C8B","line":"#3A332B","pri":"#EFE7DA","onpri":"#1A1714","acc":"#E08A5F","onacc":"#1A1714"}},
  "neon": {"name":"Neon","mode":"dark","disp":"'Unbounded'","body":"'Inter'","light":{"sur":"#F7F7F2","card":"#FFFFFF","ink":"#101010","mute":"#666660","line":"#E2E2DA","pri":"#101010","onpri":"#D4FF3A","acc":"#FF2D87","onacc":"#FFFFFF"},"dark":{"sur":"#0B0B0C","card":"#151517","ink":"#F4F4F0","mute":"#8D8D88","line":"#26262A","pri":"#D4FF3A","onpri":"#0B0B0C","acc":"#FF4FA0","onacc":"#0B0B0C"}},
  "ocean": {"name":"Ocean","mode":"light","disp":"'Outfit'","body":"'Outfit'","light":{"sur":"#F1F8F9","card":"#FFFFFF","ink":"#0B2A33","mute":"#557079","line":"#D3E6EA","pri":"#0E7490","onpri":"#FFFFFF","acc":"#F97362","onacc":"#FFFFFF"},"dark":{"sur":"#061A20","card":"#0D262E","ink":"#E2F3F6","mute":"#86A7B0","line":"#1C3A43","pri":"#38BDD8","onpri":"#061A20","acc":"#FF8D7E","onacc":"#1F0806"}},
  "rose": {"name":"Rose","mode":"light","disp":"'Playfair Display'","body":"'DM Sans'","light":{"sur":"#FCF6F6","card":"#FFFFFF","ink":"#2A1619","mute":"#86686D","line":"#F0DCDE","pri":"#BE3455","onpri":"#FFFFFF","acc":"#C08A2D","onacc":"#FFFFFF"},"dark":{"sur":"#170C0E","card":"#221316","ink":"#F8E9EB","mute":"#B4949A","line":"#3B2328","pri":"#FF7A98","onpri":"#170C0E","acc":"#F2C46D","onacc":"#1E1404"}},
  "dusk": {"name":"Dusk","mode":"dark","disp":"'Sora'","body":"'Manrope'","light":{"sur":"#F7F5FA","card":"#FFFFFF","ink":"#1A1625","mute":"#6C6680","line":"#E3DFEC","pri":"#5B3CC4","onpri":"#FFFFFF","acc":"#F2763A","onacc":"#FFFFFF"},"dark":{"sur":"#110E1A","card":"#1A1626","ink":"#EEEAF7","mute":"#9A93AE","line":"#2D2740","pri":"#A88BFF","onpri":"#110E1A","acc":"#FF9A5C","onacc":"#1E0C02"}},
});

/** Lo-fi (grayscale) role palettes. */
export const LOFI: Readonly<{ light: RolePalette; dark: RolePalette }> = freeze({
  "light": {
    "sur": "#F4F4F5",
    "card": "#FFFFFF",
    "ink": "#3F3F46",
    "mute": "#A1A1AA",
    "line": "#D4D4D8",
    "pri": "#52525B",
    "onpri": "#FAFAFA",
    "acc": "#71717A",
    "onacc": "#FFFFFF"
  },
  "dark": {
    "sur": "#18181B",
    "card": "#232326",
    "ink": "#D4D4D8",
    "mute": "#71717A",
    "line": "#3F3F46",
    "pri": "#A1A1AA",
    "onpri": "#18181B",
    "acc": "#8B8B93",
    "onacc": "#111113"
  }
});

/** The role names that `bg-pri`-style classes accept. */
export const ROLE: ReadonlySet<string> = new Set(["sur","card","ink","mute","line","pri","onpri","acc","onacc"]);

/** Patterns: one word that stands for several classes. */
export const PAT: Readonly<Record<string, readonly string[]>> = freeze({
  "screen": ["col","bg-sur","fg-ink","f-body","t-base","h-full","scroll-y"],
  "btn": ["row","mid","gap-2","px-5","py-3","r-btn","f-btn","bg-pri","fg-onpri","semi","t-sm","nosh","nowrap","hov:lift","prs:shrink"],
  "ghost": ["row","mid","gap-2","px-5","py-3","r-btn","f-btn","b","b-line","fg-ink","semi","t-sm","nosh","nowrap","hov:bg-ink/5","prs:shrink"],
  "chip": ["row","mid","gap-1","px-3.5","py-1.5","r-btn","f-btn","b","b-line","t-xs","med","fg-ink","nosh","nowrap","hov:b-ink","on:bg-ink","on:fg-sur","on:b-ink"],
  "pill": ["row","vmid","gap-1","px-2.5","py-1","r-full","t-2xs","bold","up","trk-wide","bg-acc/15","fg-acc","self-s"],
  "cardy": ["col","gap-3","p-4","r-card","bg-card","sh"],
  "glass": ["bg-sur/70","blur-bg","b","b-line/60"],
  "mobdock": ["abs","pin-b","pin-x","mx-3","mb-7","p-2","r-3xl","glass","sh-xl","row","btw","vmid","z-20"],
  "topbar": ["stick","row","btw","vmid","px-5","mob:pt-14","desk:pt-4","pb-3","bg-sur/80","blur-bg","z-20"],
  "tab": ["col","mid","gap-0.5","px-3.5","py-1.5","r-2xl","fg-mute","t-2xs","med","hov:fg-ink","on:bg-pri/10","on:fg-pri"],
  "sheet": ["abs","pin-b","pin-x","rt-3xl","bg-card","sh-xl","p-5","pb-10","col","gap-3","z-30","grab"],
  "scrim": ["abs","inset","bg-ink/40","z-20"],
  "toast": ["abs","pin-t","pin-x","mx-4","mt-14","row","vmid","gap-3","px-4","py-3","r-2xl","bg-ink","fg-sur","sh-xl","z-40","t-sm"],
  "fab": ["abs","pin-br","mr-5","mb-28","sz-14","r-full","bg-acc","fg-onacc","mid","sh-lg","z-20","hov:lift","prs:shrink"],
  "field": ["row","vmid","gap-2","px-4","py-3","r-field","bg-card","b","b-line","fg-mute","t-sm"],
  "ava": ["img-1:1","sz-10","r-full","clip","nosh"],
  "iconbtn": ["sz-10","r-full","mid","bg-card","b","b-line","nosh","hov:lift","prs:shrink"],
  "hero": ["col","gap-3","py-6"],
  "stack": ["col","gap-3"],
  "strip": ["row","gap-2","scroll-x","nosh"],
  "hr": ["h-px","bg-line","nosh"],
  "board": ["rel","clip","dots","bg-sur","w-full","nosh","r-xl","b","b-line"],
  "note": ["abs","col","gap-1","p-3","w-44","bg-acc/20","fg-ink","r-sm","sh","t-sm"],
  "frame": ["abs","col","gap-2","p-4","r-xl","bg-card","b","b-line","sh-sm"],
  "sw": ["sz-12","r-lg","sh-sm","nosh"],
  "wire": ["b","dash","b-line","r-lg"],
  "bubble": ["self-s","maxw-64","px-4","py-2.5","r-2xl","bg-card","b","b-line","t-sm"],
  "me": ["self-e","maxw-64","px-4","py-2.5","r-2xl","bg-pri","fg-onpri","t-sm"],
});

/** Kits: one `@name` that drops in a whole tree expression. */
export const KITS: Readonly<Record<string, string>> = freeze({
  "navbar": "topbar > iconbtn > ico-menu ^ \"Fernway\" f-disp bold t-lg + iconbtn rel click-\"Cart\" > ico-shopping_bag + (abs pin-tr sz-4 r-full bg-acc fg-onacc mid t-2xs bold hidden*CART==0 > \"{CART}\")",
  "search": "field > ico-search + \"Search plants\" grow + ico-tune fg-ink",
  "chips": "strip > chip on \"All\" + chip \"Indoor\" + chip \"Low light\" + chip \"Pet safe\" + chip \"Rare\"",
  "dock": "mobdock > (tab on*TAB==1 click-set-TAB=1 > ico-home solid*TAB==1 + \"Home\") + (tab on*TAB==2 click-set-TAB=2 > ico-search solid*TAB==2 + \"Search\") + (tab on*TAB==3 click-set-TAB=3 > ico-favorite solid*TAB==3 + \"Saved\") + (tab on*TAB==4 click-set-TAB=4 > ico-person solid*TAB==4 + \"You\")",
  "card": "cardy > img-4:3 r-xl + lih2 t-lg + lip10 t-sm fg-mute + row btw vmid > \"$48\" bold t-lg + btn py-2 \"Add\"",
  "listrow": "row gap-3 vmid py-3 bb b-line > ava + (col grow gap-0.5 > lih2 t-sm + lip4 t-xs fg-mute) + ico-chevron_right fg-mute",
  "hero": "hero > pill \"New season\" + lih5 t-4xl + lip16 fg-mute + row gap-2 > btn \"Shop now\" + ghost \"Learn more\"",
  "sheet": "sheet in-up > (row btw vmid > lih2 t-xl + ico-close fg-mute) + lip14 t-sm fg-mute + btn \"Continue\"",
  "toast": "toast in-down > ico-check_circle solid fg-acc + \"Added to cart\" med grow + \"Undo\" semi fg-acc",
  "fab": "fab in-pop > ico-add",
  "login": "col gap-3 p-5 > lih3 t-2xl + field > \"Email\" ^ field > \"Password\" ^ btn \"Sign in\" + \"Forgot password?\" t-sm fg-pri self-c",
  "stats": "g3 gap-2 > (cardy p-3 gap-0.5 > \"128\" f-disp t-2xl bold + \"Plants\" t-xs fg-mute)*3",
  "empty": "col mid gap-3 p-8 t-c > (sz-16 r-full bg-pri/10 fg-pri mid > ico-potted_plant t-2xl) + lih3 t-xl + lip12 t-sm fg-mute + btn \"Add a plant\"",
  "canvas": "board h-120 > (note at-40,40 rot--2 > \"Moodboard\" semi + lip10 t-xs) + (img-4:3 at-48,210 w-56 r-xl sh-lg rot-2) + (frame at-330,36 w-72 > \"Palette\" t-2xs semi up trk-wide fg-mute + (row gap-2 > (sw bg-pri) + (sw bg-acc) + (sw bg-ink) + (sw bg-card b b-line))) + (frame at-330,190 w-72 > \"Type\" t-2xs semi up trk-wide fg-mute + \"Aa Display\" f-disp t-3xl bold lh-tight + \"Body copy, quiet and calm\" t-sm fg-mute) + (frame at-660,36 w-64 > \"Components\" t-2xs semi up trk-wide fg-mute + btn \"Primary\" + ghost \"Secondary\" + (row gap-2 > chip on \"On\" + chip \"Off\")) + (note at-680,330 rot-2 bg-pri/15 > \"Next\" semi + lip6 t-xs)",
  "flow": "board h-60 > (frame at-24,40 w-36 mid > ico-login fg-pri + \"Sign in\" semi t-sm) + (h-0.5 w-16 bg-ink/30 at-172,88) + (frame at-240,40 w-36 mid > ico-home fg-pri + \"Home\" semi t-sm) + (h-0.5 w-16 bg-ink/30 at-388,88) + (frame at-456,40 w-36 mid > ico-shopping_bag fg-pri + \"Cart\" semi t-sm) + (note at-250,160 rot--1 > \"Empty cart?\" semi + lip6 t-xs)",
  "skel": "col gap-2 p-4 wire > (h-3 w-1/2 r-full bg-ink/15) + (h-2 w-full r-full bg-ink/10)*3 + (h-24 r-md bg-ink/5 mid > ico-image fg-mute)",
  "tabs": "row p-1 r-xl bg-ink/5 gap-1 > (grow mid py-2 r-lg bg-card sh-sm semi t-sm > \"Overview\") + (grow mid py-2 r-lg fg-mute t-sm med > \"Activity\") + (grow mid py-2 r-lg fg-mute t-sm med > \"Settings\")",
  "switch": "row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*ON click-toggle-ON > sz-5 r-full bg-card sh-sm ml-auto*ON",
  "settings": "col > (row btw vmid py-3 bb b-line > (row vmid gap-3 > ico-notifications fg-mute + \"Notifications\" med t-sm) + (row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*NOTIF click-toggle-NOTIF > sz-5 r-full bg-card sh-sm ml-auto*NOTIF)) + (row btw vmid py-3 bb b-line > (row vmid gap-3 > ico-sync fg-mute + \"Sync\" med t-sm) + (row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*SYNC click-toggle-SYNC > sz-5 r-full bg-card sh-sm ml-auto*SYNC)) + (row btw vmid py-3 > (row vmid gap-3 > ico-science fg-mute + \"Beta features\" med t-sm) + (row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*BETA click-toggle-BETA > sz-5 r-full bg-card sh-sm ml-auto*BETA))",
  "profile": "col mid gap-2 py-6 t-c > ava sz-20 + lih2 t-xl bold + lip6 t-sm fg-mute + (row gap-6 mt-2 > (col mid > \"248\" bold t-lg + \"Posts\" t-xs fg-mute) + (col mid > \"12k\" bold t-lg + \"Followers\" t-xs fg-mute) + (col mid > \"310\" bold t-lg + \"Following\" t-xs fg-mute)) + (row gap-2 mt-2 > btn \"Follow\" + ghost \"Message\")",
  "pricing": "g1 md:g3 gap-4 > (cardy p-6 gap-3 > \"Starter\" semi fg-mute + \"$0\" f-disp t-4xl bold + lip12 t-sm fg-mute + ghost \"Choose\") + (cardy p-6 gap-3 b b-pri > pill \"Popular\" + \"Pro\" semi fg-mute + \"$12\" f-disp t-4xl bold + lip12 t-sm fg-mute + btn \"Choose\") + (cardy p-6 gap-3 > \"Team\" semi fg-mute + \"$29\" f-disp t-4xl bold + lip12 t-sm fg-mute + ghost \"Choose\")",
  "form": "col gap-3 > lih3 t-2xl bold + (col gap-1 > \"Name\" t-xs semi fg-mute + field > \"Sam Rivera\") + (col gap-1 > \"Email\" t-xs semi fg-mute + field > \"sam@mail.com\") + (row vmid gap-2 t-sm > (sz-5 r-md bg-pri fg-onpri mid > ico-check t-xs) + \"I agree to the terms\") + btn \"Create account\"",
  "post": "cardy gap-3 > (row vmid gap-3 > ava sz-9 + (col grow > lih2 t-sm semi + \"2h ago\" t-xs fg-mute) + ico-more_horiz fg-mute) + lip18 t-sm + img-4:3 r-xl + (row gap-5 fg-mute t-sm > (row vmid gap-1 > ico-favorite + \"128\") + (row vmid gap-1 > ico-chat_bubble + \"14\") + (row vmid gap-1 > ico-share + \"Share\"))",
  "chat": "col gap-2 > bubble > lip9 ^ me > lip6 ^ bubble > lip5 ^ (row vmid gap-2 mt-2 > field grow > \"Message…\" ^ iconbtn bg-pri fg-onpri > ico-send)",
  "modal": "abs inset z-30 mid p-6 bg-ink/40 > (cardy p-6 gap-3 w-full maxw-80 in-pop > (sz-12 r-full bg-pri/10 fg-pri mid > ico-celebration t-xl) + lih3 t-xl bold + lip14 t-sm fg-mute + (row gap-2 mt-2 > ghost grow \"Later\" + btn grow \"Okay\"))",
  "sidebar": "col gap-1 w-60 p-4 br b-line h-full nosh > (row vmid gap-2 px-2 pb-4 > (sz-8 r-lg bg-pri fg-onpri mid > ico-spa) + \"Fernway\" f-disp bold) + (row vmid gap-3 px-3 py-2 r-lg bg-pri/10 fg-pri semi t-sm > ico-dashboard + \"Dashboard\") + (row vmid gap-3 px-3 py-2 r-lg fg-mute t-sm hov:bg-ink/5 > ico-inventory_2 + \"Orders\") + (row vmid gap-3 px-3 py-2 r-lg fg-mute t-sm hov:bg-ink/5 > ico-group + \"Customers\") + (row vmid gap-3 px-3 py-2 r-lg fg-mute t-sm hov:bg-ink/5 > ico-settings + \"Settings\")",
  "table": "cardy p-0 gap-0 clip > (row px-4 py-2.5 bb b-line t-xs semi fg-mute up trk-wide > \"Name\" grow + \"Status\" w-24 + \"Total\" w-20 t-r) + (row vmid px-4 py-3 bb b-line t-sm > lih2 grow + (w-24 > pill \"Paid\") + \"$48\" w-20 t-r semi)*3",
  "onboard": "col mid gap-4 p-8 t-c > img-1:1 w-56 r-3xl + lih4 t-2xl bold + lip14 fg-mute + (row gap-1.5 > (w-6 h-2 r-full bg-pri) + (sz-2 r-full bg-ink/20)*2) + btn w-full \"Next\"",
  "media": "cardy gap-4 > img-1:1 r-xl + (row btw vmid > (col > lih2 t-lg bold + lih2 t-sm fg-mute) + ico-favorite solid fg-pri) + (col gap-1 > (h-1 r-full bg-ink/10 > h-1 w-1/2 r-full bg-pri) + (row btw t-2xs fg-mute > \"1:42\" + \"3:28\")) + (row aro vmid > ico-shuffle fg-mute + ico-skip_previous t-2xl + (sz-14 r-full bg-pri fg-onpri mid > ico-pause solid t-2xl) + ico-skip_next t-2xl + ico-repeat fg-mute)",
  "steps": "row vmid gap-2 > (sz-7 r-full bg-pri fg-onpri mid t-xs bold > \"1\") + (h-0.5 grow bg-pri) + (sz-7 r-full bg-pri fg-onpri mid t-xs bold > \"2\") + (h-0.5 grow bg-line) + (sz-7 r-full b b-line fg-mute mid t-xs bold > \"3\")",
  "banner": "row vmid gap-3 p-4 r-2xl bg-grad fg-onpri > ico-local_shipping t-2xl + (col grow > \"Free shipping\" semi + lip6 t-xs op-80) + ico-arrow_forward",
  "kanban": "row gap-4 scroll-x > (col gap-2 w-64 nosh p-3 r-2xl bg-ink/5 > (row btw vmid > lih2 semi t-sm + \"3\" t-xs fg-mute) + (cardy p-3 gap-1 > lih3 t-sm semi + lip6 t-xs fg-mute)*3)*3",
  "gallery": "g2 md:g3 lg:g4 gap-2 > (img-1:1 r-lg)*8",
  "footer": "col md:row gap-4 md:btw md:vmid px-5 md:px-16 py-8 bt b-line t-sm fg-mute > \"© 2026 Fernway\" + (row wrap gap-6 > \"About\" + \"Help\" + \"Privacy\" + \"Terms\")",
  "nav": "row btw vmid px-5 md:px-12 py-4 bb b-line bg-sur > \"Fernway\" f-disp bold t-lg + (hide md:row gap-6 t-sm fg-mute > \"Shop\" + \"About\" + \"Journal\") + (row vmid gap-2 > (hide md:row > ghost py-2 \"Sign in\") + (iconbtn md:hide > ico-menu))",
  "section": "col md:row gap-6 md:gap-10 md:vmid px-5 md:px-12 py-10 > (col gap-3 grow > pill \"Feature\" + lih4 t-3xl md:t-4xl lg:t-5xl + lip18 fg-mute + (row gap-2 > btn \"Get started\" + ghost \"Docs\")) + (img-4:3 grow r-2xl)",
  "features": "g1 sm:g2 lg:g3 gap-4 px-5 md:px-12 py-8 > (col gap-2 p-5 r-2xl bg-card b b-line > (sz-10 r-xl bg-pri/10 fg-pri mid > ico-bolt) + lih2 t-lg semi + lip12 t-sm fg-mute)*3",
  "cards": "g1 sm:g2 lg:g3 gap-4 > @card*3",
});

/** Font sizes in px. */
export const TS: Readonly<Record<string, number>> = freeze({"2xs":10,"xs":12,"sm":14,"base":16,"lg":18,"xl":20,"2xl":24,"3xl":30,"4xl":36,"5xl":48,"6xl":60});
/** Radius steps. */
export const RAD: Readonly<Record<string, string>> = freeze({"none":"0","sm":"4px","md":"8px","lg":"12px","xl":"16px","2xl":"20px","3xl":"28px","full":"999px"});
/** Shadow steps. */
export const SHD: Readonly<Record<string, string>> = freeze({
  "sm": "0 1px 2px rgb(0 0 0/.06),0 1px 3px rgb(0 0 0/.08)",
  "": "0 1px 2px rgb(0 0 0/.05),0 6px 16px -4px rgb(0 0 0/.12)",
  "lg": "0 2px 4px rgb(0 0 0/.06),0 16px 32px -8px rgb(0 0 0/.22)",
  "xl": "0 4px 8px rgb(0 0 0/.06),0 28px 56px -12px rgb(0 0 0/.32)",
});
/** Line heights. */
export const LH: Readonly<Record<string, number>> = freeze({"none":1,"tight":1.12,"snug":1.3,"normal":1.5,"loose":1.75});
/** Letter spacings. */
export const TRK: Readonly<Record<string, string>> = freeze({"tighter":"-0.04em","tight":"-0.02em","normal":"0","wide":"0.04em","wider":"0.08em"});
/** Lo-fi replacement for every shadow: a 1.5px line ring. */
export const LOFISH = "0 0 0 1.5px var(--c-line)";

/** Fixed utilities: one class, a set of declarations (or a function of the context for lo-fi variants). */
export const FIX: Readonly<Record<string, Decls | ((c: { lofi: boolean }) => Decls)>> = freeze({
  "row": {"display":"flex","flex-direction":"row"},
  "col": {"display":"flex","flex-direction":"column"},
  "wrap": {"flex-wrap":"wrap"},
  "mid": {"align-items":"center","justify-content":"center"},
  "vmid": {"align-items":"center"},
  "btw": {"justify-content":"space-between"},
  "aro": {"justify-content":"space-around"},
  "end": {"justify-content":"flex-end"},
  "grow": {"flex":"1 1 0%"},
  "nosh": {"flex-shrink":"0"},
  "self-s": {"align-self":"flex-start"},
  "self-c": {"align-self":"center"},
  "self-e": {"align-self":"flex-end"},
  "abs": {"position":"absolute"},
  "rel": {"position":"relative"},
  "stick": {"position":"sticky","top":"0"},
  "inset": {"position":"absolute","inset":"0"},
  "pin-t": {"top":"0"},
  "pin-b": {"bottom":"0"},
  "pin-l": {"left":"0"},
  "pin-r": {"right":"0"},
  "pin-x": {"left":"0","right":"0"},
  "pin-y": {"top":"0","bottom":"0"},
  "pin-tl": {"top":"0","left":"0"},
  "pin-tr": {"top":"0","right":"0"},
  "pin-bl": {"bottom":"0","left":"0"},
  "pin-br": {"bottom":"0","right":"0"},
  "clip": {"overflow":"hidden"},
  "scroll-x": {"overflow-x":"auto","scrollbar-width":"none"},
  "scroll-y": {"overflow-y":"auto","scrollbar-width":"none"},
  "hide": {"display":"none"},
  "hidden": {"display":"none"},
  "it": {"font-style":"italic"},
  "up": {"text-transform":"uppercase"},
  "nowrap": {"white-space":"nowrap"},
  "trunc": {"white-space":"nowrap","overflow":"hidden","text-overflow":"ellipsis"},
  "thin": {"font-weight":"200"},
  "light": {"font-weight":"300"},
  "med": {"font-weight":"500"},
  "semi": {"font-weight":"600"},
  "bold": {"font-weight":"700"},
  "black": {"font-weight":"800"},
  "f-disp": {"font-family":"var(--f-disp)"},
  "f-body": {"font-family":"var(--f-body)"},
  "f-btn": {"font-family":"var(--f-btn)"},
  "f-mono": {"font-family":"'Geist Mono',monospace"},
  "f-serif": {"font-family":"'Fraunces',Georgia,serif"},
  "t-c": {"text-align":"center","--tj":"center"},
  "t-r": {"text-align":"right","--tj":"flex-end"},
  "t-l": {"text-align":"left","--tj":"flex-start"},
  "b": {"border-width":"1px","border-style":"solid"},
  "bt": {"border-top-width":"1px","border-top-style":"solid"},
  "bb": {"border-bottom-width":"1px","border-bottom-style":"solid"},
  "bl": {"border-left-width":"1px","border-left-style":"solid"},
  "br": {"border-right-width":"1px","border-right-style":"solid"},
  "dash": {"border-style":"dashed"},
  "shrink": {"transform":"scale(.96)"},
  "pop": {"transform":"scale(1.05)"},
  "dim": {"opacity":".5"},
  "bg-none": {"background":"none"},
  "bg-grad": {"background-image":"linear-gradient(135deg,var(--c-pri),var(--c-acc))"},
  "dots": {"background-image":"radial-gradient(var(--c-line) 1.2px,transparent 1.4px)","background-size":"18px 18px"},
  "blur-bg": (c: { lofi: boolean }) => (c.lofi ? {} : { "backdrop-filter": "blur(18px) saturate(1.6)", "-webkit-backdrop-filter": "blur(18px) saturate(1.6)" }),
  lift: (c: { lofi: boolean }) => ({ transform: "translateY(-2px)", "box-shadow": c.lofi ? LOFISH : SHD["lg"] as string }),
});

/** Tailwind shade steps. */
export const TWSH: readonly number[] = freeze([50,100,200,300,400,500,600,700,800,900,950]);
/** Tailwind palettes: name, then shade to hex. */
export const TWC: Readonly<Record<string, Readonly<Record<number, string>>>> = freeze({ "slate": { "50": "#f8fafc", "100": "#f1f5f9", "200": "#e2e8f0", "300": "#cbd5e1", "400": "#94a3b8", "500": "#64748b", "600": "#475569", "700": "#334155", "800": "#1e293b", "900": "#0f172a", "950": "#020617" },
 "gray": { "50": "#f9fafb", "100": "#f3f4f6", "200": "#e5e7eb", "300": "#d1d5db", "400": "#9ca3af", "500": "#6b7280", "600": "#4b5563", "700": "#374151", "800": "#1f2937", "900": "#111827", "950": "#030712" },
 "zinc": { "50": "#fafafa", "100": "#f4f4f5", "200": "#e4e4e7", "300": "#d4d4d8", "400": "#a1a1aa", "500": "#71717a", "600": "#52525b", "700": "#3f3f46", "800": "#27272a", "900": "#18181b", "950": "#09090b" },
 "neutral": { "50": "#fafafa", "100": "#f5f5f5", "200": "#e5e5e5", "300": "#d4d4d4", "400": "#a3a3a3", "500": "#737373", "600": "#525252", "700": "#404040", "800": "#262626", "900": "#171717", "950": "#0a0a0a" },
 "stone": { "50": "#fafaf9", "100": "#f5f5f4", "200": "#e7e5e4", "300": "#d6d3d1", "400": "#a8a29e", "500": "#78716c", "600": "#57534e", "700": "#44403c", "800": "#292524", "900": "#1c1917", "950": "#0c0a09" },
 "red": { "50": "#fef2f2", "100": "#fee2e2", "200": "#fecaca", "300": "#fca5a5", "400": "#f87171", "500": "#ef4444", "600": "#dc2626", "700": "#b91c1c", "800": "#991b1b", "900": "#7f1d1d", "950": "#450a0a" },
 "orange": { "50": "#fff7ed", "100": "#ffedd5", "200": "#fed7aa", "300": "#fdba74", "400": "#fb923c", "500": "#f97316", "600": "#ea580c", "700": "#c2410c", "800": "#9a3412", "900": "#7c2d12", "950": "#431407" },
 "amber": { "50": "#fffbeb", "100": "#fef3c7", "200": "#fde68a", "300": "#fcd34d", "400": "#fbbf24", "500": "#f59e0b", "600": "#d97706", "700": "#b45309", "800": "#92400e", "900": "#78350f", "950": "#451a03" },
 "yellow": { "50": "#fefce8", "100": "#fef9c3", "200": "#fef08a", "300": "#fde047", "400": "#facc15", "500": "#eab308", "600": "#ca8a04", "700": "#a16207", "800": "#854d0e", "900": "#713f12", "950": "#422006" },
 "lime": { "50": "#f7fee7", "100": "#ecfccb", "200": "#d9f99d", "300": "#bef264", "400": "#a3e635", "500": "#84cc16", "600": "#65a30d", "700": "#4d7c0f", "800": "#3f6212", "900": "#365314", "950": "#1a2e05" },
 "green": { "50": "#f0fdf4", "100": "#dcfce7", "200": "#bbf7d0", "300": "#86efac", "400": "#4ade80", "500": "#22c55e", "600": "#16a34a", "700": "#15803d", "800": "#166534", "900": "#14532d", "950": "#052e16" },
 "emerald": { "50": "#ecfdf5", "100": "#d1fae5", "200": "#a7f3d0", "300": "#6ee7b7", "400": "#34d399", "500": "#10b981", "600": "#059669", "700": "#047857", "800": "#065f46", "900": "#064e3b", "950": "#022c22" },
 "teal": { "50": "#f0fdfa", "100": "#ccfbf1", "200": "#99f6e4", "300": "#5eead4", "400": "#2dd4bf", "500": "#14b8a6", "600": "#0d9488", "700": "#0f766e", "800": "#115e59", "900": "#134e4a", "950": "#042f2e" },
 "cyan": { "50": "#ecfeff", "100": "#cffafe", "200": "#a5f3fc", "300": "#67e8f9", "400": "#22d3ee", "500": "#06b6d4", "600": "#0891b2", "700": "#0e7490", "800": "#155e75", "900": "#164e63", "950": "#083344" },
 "sky": { "50": "#f0f9ff", "100": "#e0f2fe", "200": "#bae6fd", "300": "#7dd3fc", "400": "#38bdf8", "500": "#0ea5e9", "600": "#0284c7", "700": "#0369a1", "800": "#075985", "900": "#0c4a6e", "950": "#082f49" },
 "blue": { "50": "#eff6ff", "100": "#dbeafe", "200": "#bfdbfe", "300": "#93c5fd", "400": "#60a5fa", "500": "#3b82f6", "600": "#2563eb", "700": "#1d4ed8", "800": "#1e40af", "900": "#1e3a8a", "950": "#172554" },
 "indigo": { "50": "#eef2ff", "100": "#e0e7ff", "200": "#c7d2fe", "300": "#a5b4fc", "400": "#818cf8", "500": "#6366f1", "600": "#4f46e5", "700": "#4338ca", "800": "#3730a3", "900": "#312e81", "950": "#1e1b4b" },
 "violet": { "50": "#f5f3ff", "100": "#ede9fe", "200": "#ddd6fe", "300": "#c4b5fd", "400": "#a78bfa", "500": "#8b5cf6", "600": "#7c3aed", "700": "#6d28d9", "800": "#5b21b6", "900": "#4c1d95", "950": "#2e1065" },
 "purple": { "50": "#faf5ff", "100": "#f3e8ff", "200": "#e9d5ff", "300": "#d8b4fe", "400": "#c084fc", "500": "#a855f7", "600": "#9333ea", "700": "#7e22ce", "800": "#6b21a8", "900": "#581c87", "950": "#3b0764" },
 "fuchsia": { "50": "#fdf4ff", "100": "#fae8ff", "200": "#f5d0fe", "300": "#f0abfc", "400": "#e879f9", "500": "#d946ef", "600": "#c026d3", "700": "#a21caf", "800": "#86198f", "900": "#701a75", "950": "#4a044e" },
 "pink": { "50": "#fdf2f8", "100": "#fce7f3", "200": "#fbcfe8", "300": "#f9a8d4", "400": "#f472b6", "500": "#ec4899", "600": "#db2777", "700": "#be185d", "800": "#9d174d", "900": "#831843", "950": "#500724" },
 "rose": { "50": "#fff1f2", "100": "#ffe4e6", "200": "#fecdd3", "300": "#fda4af", "400": "#fb7185", "500": "#f43f5e", "600": "#e11d48", "700": "#be123c", "800": "#9f1239", "900": "#881337", "950": "#4c0519" } });

/** Tailwind color prefix to CSS property. */
export const TWPROP: Readonly<Record<string, string>> = freeze({ bg: "background-color", fg: "color", text: "color", b: "border-color", border: "border-color", bt: "border-top-color", bb: "border-bottom-color", outline: "outline-color", fill: "--pf", stroke: "--ps", accent: "accent-color" });
/** Matches a Tailwind color token: prefix, palette, optional shade, optional alpha. */
export const TWRX = /^(bg|fg|text|b|border|bt|bb|outline|fill|stroke|accent)-([a-z]+)(?:-(\d{2,3}))?(?:\/(\d{1,3}))?$/;

/** Breakpoints in px. */
export const BP: Readonly<Record<string, number>> = freeze({"sm":640,"md":768,"lg":1024,"xl":1280,"2xl":1536});
/** Screen device presets. */
export interface DevPreset { dev: "mobile" | "tablet" | "desktop" | "canvas"; w: number; h: number; ico: string; label: string }
export const DEVS: Readonly<Record<string, DevPreset>> = freeze({
  "phone": {"dev":"mobile","w":390,"h":844,"ico":"smartphone","label":"Phone"},
  "tablet": {"dev":"tablet","w":820,"h":1180,"ico":"tablet_mac","label":"Tablet"},
  "desktop": {"dev":"desktop","w":1280,"h":800,"ico":"desktop_windows","label":"Desktop"},
  "canvas": {"dev":"canvas","w":1440,"h":900,"ico":"draw","label":"Canvas"},
});

/** Built-in stroke paths (view box 0 0 100 100). */
export const PATHS: Readonly<Record<string, string>> = freeze({
  "wave": "M2 50 C 16 18, 34 18, 50 50 S 84 82, 98 50",
  "loop": "M4 72 C 24 72, 28 18, 50 18 C 72 18, 72 56, 50 56 C 28 56, 34 88, 60 88 C 80 88, 90 62, 96 50",
  "zigzag": "M2 72 L20 28 L38 72 L56 28 L74 72 L92 28",
  "swoosh": "M2 82 C 30 88, 62 72, 98 14",
  "scribble": "M4 62 C 14 18, 26 92, 36 46 S 56 8, 62 56 S 82 96, 96 34",
  "arrow": "M4 50 L92 50 M70 28 L94 50 L70 72",
  "underline": "M2 62 C 30 50, 70 50, 98 58",
  "circle": "M50 6 A44 44 0 1 1 49.9 6",
  "star": "M50 5 L61 38 L95 38 L67 58 L78 92 L50 72 L22 92 L33 58 L5 38 L39 38 Z",
  "heart": "M50 88 C 20 66, 4 46, 14 25 C 24 8, 45 12, 50 28 C 55 12, 76 8, 86 25 C 96 46, 80 66, 50 88 Z",
  "blob": "M50 8 C 76 6, 95 28, 90 52 C 86 78, 62 94, 40 90 C 16 86, 4 62, 10 38 C 15 18, 30 9, 50 8 Z",
  "spark": "M50 4 C 52 40, 60 48, 96 50 C 60 52, 52 60, 50 96 C 48 60, 40 52, 4 50 C 40 48, 48 40, 50 4 Z",
});

/** One suggestion group: name, then [class, description] pairs. */
export type VocabGroup = readonly [string, readonly (readonly [string, string])[]];
/** Grouped suggestion list with descriptions. */
export const VOCAB: readonly VocabGroup[] = freeze<VocabGroup[]>([
  ["Kits",[["@nav","Responsive top nav: links from md"],["@section","Text and image, side by side from md"],["@features","1, 2 or 3 columns by width"],["@cards","Product cards, 1 to 3 columns"],["@navbar","Top bar with menu, title and bag"],["@dock","Floating mobile dock with four tabs"],["@search","Search field with icons"],["@chips","Scrolling row of filter chips"],["@card","Product card: image, title, price, button"],["@listrow","Avatar, two lines and a chevron"],["@hero","Big headline, copy and two buttons"],["@sheet","Bottom sheet with a handle"],["@toast","Little message that drops in from the top"],["@fab","Floating action button"],["@login","Email, password and sign in"],["@stats","Three numbers in cards"],["@empty","Friendly empty state"],["@tabs","Segmented tabs"],["@switch","Toggle switch wired to ON"],["@settings","Settings rows with working switches"],["@profile","Avatar, name, stats and buttons"],["@post","Social post with image and actions"],["@chat","Chat bubbles and a message field"],["@form","Sign-up form with labels"],["@modal","Dialog over a dark veil"],["@onboard","Onboarding slide with page dots"],["@media","Music player card"],["@steps","Three-step progress"],["@banner","Gradient promo banner"],["@gallery","Grid of six images"],["@table","Table with header and rows"],["@pricing","Three pricing tiers"],["@sidebar","Desktop side navigation"],["@kanban","Three columns of cards"],["@footer","Desktop footer links"],["@skel","Wireframe skeleton block"]]],
  ["Canvas",[["@canvas","Design board: notes, palette, type, components"],["@flow","User flow: screens joined by lines"],["board","Free canvas; children place with at-"],["at-40,80","Place at x 40, y 80 (drag it on the canvas)"],["note","Sticky note"],["frame","Labelled card that floats"],["sw","Color swatch; add bg-pri"],["dots","Dotted grid background"],["wire","Dashed wireframe outline"],["rot--3","Tilt 3° left"],["rot-2","Tilt 2° right"],["z-10","Bring forward"]]],
  ["Interaction",[["click-\"Cart\"","Tap goes to a screen"],["click-back","Tap goes back"],["click-delay-200","Wait 200ms before the tap acts"],["sl-\"Product\"","Swipe left goes to a screen"],["sr-back","Swipe right goes back"],["su-\"Cart\"","Swipe up goes to a screen"],["sl-2","Swipe sensitivity, 1 stiff to 5 light"],["click-toggle-SAVED","Tap flips a true/false"],["click-inc-CART","Tap adds 1"],["click-dec-CART","Tap takes 1 away"],["click-set-TAB=2","Tap sets a value"],["click-show-SHEET","Tap sets it true"],["click-hide-SHEET","Tap sets it false"],["click-play","Tap replays this screen's motion"],["focus-set-EDIT=1","Gaining focus sets a value"],["focus-lost-set-EDIT=0","Losing focus sets a value"],["hover-show-TIP","Pointer entering sets it true"],["hover-lost-hide-TIP","Pointer leaving sets it false"],["hold-\"Menu\"","Holding 500ms goes to a screen"],["dbl-toggle-SAVED","Double-tap flips a true/false"],["seen-inc-PAGE","First scroll into view adds 1"],["after-2000-\"Home\"","Acts 2000ms after it appears"],["every-3000-inc-SLIDE","Acts every 3000ms while shown"],["key-enter-\"Done\"","A key press acts"],["type-NAME","Text edits write to data"],["tr-fade","Fade to the next screen"],["tr-up","Next screen slides up"],["tr-none","Cut with no transition"]]],
  ["Data & logic",[["hidden","Always hidden"],["hidden*SHOWDOCK","Hidden while SHOWDOCK is true"],["hidden*!HIDEDOCK","Hidden while HIDEDOCK is false"],["show*SCORE>=20","Only shown when SCORE is 20 or more"],["on*TAB==2","On state when TAB is 2"],["solid*SAVED","Any class can take a condition"],["\"Hi {NAME}\"","Put a value in text"]]],
  ["Patterns",[["mobdock","Floats at the bottom, over the content"],["topbar","Sticks to the top, blurred"],["btn","Filled pill button"],["ghost","Outlined button"],["chip","Small filter pill; add on to select"],["pill","Tiny label tag"],["cardy","Raised card"],["glass","Frosted see-through surface"],["sheet","Bottom sheet"],["scrim","Dark veil over the screen"],["toast","Message bar at the top"],["fab","Round floating button"],["field","Input look"],["ava","Round avatar image"],["iconbtn","Round icon button"],["tab","Dock tab; add on for the current one"],["stack","Column with a gap"],["strip","Row that scrolls sideways"],["hero","Roomy column for a big intro"],["hr","Divider line"],["bubble","Chat bubble from them"],["me","Chat bubble from you"]]],
  ["Content",[["\"Hello\"","Your own text"],["lip7","Lorem ipsum, 7 words"],["lip24","Lorem paragraph, 24 words"],["lih3","Lorem headline, 3 words"],["img","Image placeholder, 4:3"],["img-16:9","Image in any ratio"],["img-1:1","Square image"],["src-photo","Your uploaded image (Style › Images)"],["src-\"https://…\"","Image from the web"],["ico-favorite","Material icon by name"],["solid","Filled icon"]]],
  ["Layout",[["row","Children side by side"],["col","Children stacked"],["mid","Center both ways"],["vmid","Center vertically in a row"],["btw","Push children apart"],["grow","Take the leftover space"],["nosh","Never shrink"],["wrap","Wrap onto new lines"],["g2","Two-column grid"],["g3","Three-column grid"],["abs","Take out of the flow"],["rel","Anchor for abs children"],["stick","Stick to the top"],["inset","Cover the parent"],["pin-b","Pin to the bottom"],["pin-x","Stretch left to right"],["pin-tr","Pin to the top right"],["clip","Hide overflow"],["scroll-x","Scroll sideways"],["self-c","Center just this one"],["g1","One-column grid"],["g4","Four-column grid"],["md:hide","Hide from 768px up"],["hide md:row","Show only from 768px up"]]],
  ["Spacing & size",[["p-4","Padding 16px (4px steps)"],["px-5","Padding left and right"],["py-3","Padding top and bottom"],["m-2","Margin 8px"],["mt-auto","Push to the bottom"],["gap-3","Space between children"],["w-full","Full width"],["w-1/2","Half width"],["h-40","Height 160px"],["sz-10","Width and height 40px"],["r-xl","Round corners 16px"],["r-full","Fully round"],["rt-3xl","Round the top corners"],["b","1px border"],["bb","Bottom border only"],["b-2","2px border"],["r-btn","Brand button corners"],["r-card","Brand card corners"],["r-field","Brand input corners"]]],
  ["Type",[["t-sm","14px"],["t-xl","20px"],["t-3xl","30px"],["semi","Weight 600"],["bold","Weight 700"],["f-disp","Brand display font"],["f-btn","Brand button font"],["f-mono","Monospace"],["f-[Space_Grotesk]","Any Google Font"],["up","Uppercase"],["trk-wide","Letter spacing"],["lh-tight","Tight lines"],["t-c","Center text"],["clamp2","Cut after two lines"],["trunc","One line with …"]]],
  ["Color & surface",[["bg-pri","Primary brand color"],["bg-acc","Accent color"],["bg-card","Card surface"],["bg-sur","Page surface"],["fg-mute","Quiet text"],["fg-onpri","Text on primary"],["bg-pri/10","Any color at 10%"],["bg-grad","Primary to accent gradient"],["b-line","Border in the line color"],["sh","Soft shadow"],["sh-xl","Deep shadow"],["op-60","60% opacity"],["blur-bg","Blur what's behind"]]],
  ["Tailwind colors",[["bg-slate-500","Slate, shades 50 to 950"],["bg-gray-500","Gray, shades 50 to 950"],["bg-zinc-500","Zinc, shades 50 to 950"],["bg-neutral-500","Neutral, shades 50 to 950"],["bg-stone-500","Stone, shades 50 to 950"],["bg-red-500","Red, shades 50 to 950"],["bg-orange-500","Orange, shades 50 to 950"],["bg-amber-500","Amber, shades 50 to 950"],["bg-yellow-500","Yellow, shades 50 to 950"],["bg-lime-500","Lime, shades 50 to 950"],["bg-green-500","Green, shades 50 to 950"],["bg-emerald-500","Emerald, shades 50 to 950"],["bg-teal-500","Teal, shades 50 to 950"],["bg-cyan-500","Cyan, shades 50 to 950"],["bg-sky-500","Sky, shades 50 to 950"],["bg-blue-500","Blue, shades 50 to 950"],["bg-indigo-500","Indigo, shades 50 to 950"],["bg-violet-500","Violet, shades 50 to 950"],["bg-purple-500","Purple, shades 50 to 950"],["bg-fuchsia-500","Fuchsia, shades 50 to 950"],["bg-pink-500","Pink, shades 50 to 950"],["bg-rose-500","Rose, shades 50 to 950"],["text-slate-600","Text color (fg- works too)"],["border-zinc-200","Border color (b- works too)"],["bg-sky-500/20","Any shade at 20%"],["hov:bg-indigo-600","On hover"],["bg-white","White"],["bg-black","Black"],["bg-transparent","See-through"],["fg-current","Same as the text color"]]],
  ["Motion",[["in-up","Rise in when it appears"],["in-fade","Fade in"],["in-pop","Pop in"],["in-left","Slide in from the left"],["stg","Stagger the children's entrances"],["lazy","Load late behind a skeleton"],["lazy-1200","Load after 1.2s"],["dl-200","Wait 200ms"],["dur-800","Take 800ms"],["loop-float","Float forever"],["loop-pulse","Pulse forever"],["loop-spin","Spin forever"],["lift","Raise with a shadow"],["shrink","Press down"]]],
  ["States & variants",[["hov:lift","When hovered"],["prs:shrink","When pressed"],["on","Turn the on state on"],["on:bg-pri","When on (selected, current)"],["foc:b-pri","When focused"],["dark:bg-card","Only in dark brand"],["lo:hide","Only in lo-fi"],["hi:sh-lg","Only in hi-fi"],["mob:px-5","Only on mobile screens"],["desk:g3","Only on desktop screens"],["sm:g2","From 640px wide"],["md:row","From 768px wide"],["lg:px-16","From 1024px wide"],["xl:g4","From 1280px wide"],["2xl:maxw-[1200px]","From 1536px wide"],["tab:px-8","Only on tablet screens"]]],
]);
