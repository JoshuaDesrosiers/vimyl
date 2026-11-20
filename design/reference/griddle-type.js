
var UCLS=new Set();
(function(){
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const clone=o=>JSON.parse(JSON.stringify(o));
let UID=0;const nid=()=>"e"+(++UID);

/* ── brand themes ── */
const THEMES={
  fern:{name:"Fern",disp:"'Bricolage Grotesque'",body:"'Inter'",
    light:{sur:"#F6F7F3",card:"#FFFFFF",ink:"#14201A",mute:"#66736B",line:"#DCE3DB",pri:"#1F5B45",onpri:"#FFFFFF",acc:"#E8754A",onacc:"#FFFFFF"},
    dark:{sur:"#0E1411",card:"#18211C",ink:"#E9F0EB",mute:"#93A39A",line:"#2A362F",pri:"#7CCFA9",onpri:"#0E1411",acc:"#FF936A",onacc:"#1A0D07"}},
  ember:{name:"Ember",disp:"'Fraunces'",body:"'DM Sans'",
    light:{sur:"#FBF6F1",card:"#FFFFFF",ink:"#24160F",mute:"#7A6558",line:"#EADDD2",pri:"#C2410C",onpri:"#FFFFFF",acc:"#0F766E",onacc:"#FFFFFF"},
    dark:{sur:"#160F0B",card:"#221812",ink:"#F6EAE1",mute:"#B09A8C",line:"#3A2B21",pri:"#FB8A4C",onpri:"#160F0B",acc:"#5EEAD4",onacc:"#04201C"}},
  tide:{name:"Tide",disp:"'Space Grotesk'",body:"'Inter'",
    light:{sur:"#F4F7FB",card:"#FFFFFF",ink:"#0F1A2B",mute:"#5E6B80",line:"#DCE3EE",pri:"#2754E6",onpri:"#FFFFFF",acc:"#E5A800",onacc:"#1A1400"},
    dark:{sur:"#0B1120",card:"#141C2F",ink:"#E6ECF7",mute:"#8C9AB3",line:"#243049",pri:"#7C9CFF",onpri:"#0B1120",acc:"#FFD34D",onacc:"#1A1400"}},
  grape:{name:"Grape",disp:"'Syne'",body:"'Manrope'",
    light:{sur:"#FAF7FC",card:"#FFFFFF",ink:"#1E1328",mute:"#6F6380",line:"#E6DDEE",pri:"#6D28D9",onpri:"#FFFFFF",acc:"#DB2777",onacc:"#FFFFFF"},
    dark:{sur:"#120C18",card:"#1C1424",ink:"#F1EAF7",mute:"#A497B3",line:"#33283F",pri:"#B794FF",onpri:"#120C18",acc:"#FF6FB1",onacc:"#20061A"}}};
const LOFI={light:{sur:"#F4F4F5",card:"#FFFFFF",ink:"#3F3F46",mute:"#A1A1AA",line:"#D4D4D8",pri:"#52525B",onpri:"#FAFAFA",acc:"#71717A",onacc:"#FFFFFF"},
  dark:{sur:"#18181B",card:"#232326",ink:"#D4D4D8",mute:"#71717A",line:"#3F3F46",pri:"#A1A1AA",onpri:"#18181B",acc:"#8B8B93",onacc:"#111113"}};
const ROLE=new Set(Object.keys(LOFI.light));

/* ── class language ── */
/* patterns: one short class that stands for a bundle of small ones (later classes win) */
const PAT={
  screen:"col bg-sur fg-ink f-body t-base h-full scroll-y",
  btn:"row mid gap-2 px-5 py-3 r-btn f-btn bg-pri fg-onpri semi t-sm nosh nowrap hov:lift prs:shrink",
  ghost:"row mid gap-2 px-5 py-3 r-btn f-btn b b-line fg-ink semi t-sm nosh nowrap hov:bg-ink/5 prs:shrink",
  chip:"row mid gap-1 px-3.5 py-1.5 r-btn f-btn b b-line t-xs med fg-ink nosh nowrap hov:b-ink on:bg-ink on:fg-sur on:b-ink",
  pill:"row vmid gap-1 px-2.5 py-1 r-full t-2xs bold up trk-wide bg-acc/15 fg-acc self-s",
  cardy:"col gap-3 p-4 r-card bg-card sh",
  glass:"bg-sur/70 blur-bg b b-line/60",
  mobdock:"abs pin-b pin-x mx-3 mb-7 p-2 r-3xl glass sh-xl row btw vmid z-20",
  topbar:"stick row btw vmid px-5 mob:pt-14 desk:pt-4 pb-3 bg-sur/80 blur-bg z-20",
  tab:"col mid gap-0.5 px-3.5 py-1.5 r-2xl fg-mute t-2xs med hov:fg-ink on:bg-pri/10 on:fg-pri",
  sheet:"abs pin-b pin-x rt-3xl bg-card sh-xl p-5 pb-10 col gap-3 z-30 grab",
  scrim:"abs inset bg-ink/40 z-20",
  toast:"abs pin-t pin-x mx-4 mt-14 row vmid gap-3 px-4 py-3 r-2xl bg-ink fg-sur sh-xl z-40 t-sm",
  fab:"abs pin-br mr-5 mb-28 sz-14 r-full bg-acc fg-onacc mid sh-lg z-20 hov:lift prs:shrink",
  field:"row vmid gap-2 px-4 py-3 r-field bg-card b b-line fg-mute t-sm",
  ava:"img-1:1 sz-10 r-full clip nosh",
  iconbtn:"sz-10 r-full mid bg-card b b-line nosh hov:lift prs:shrink",
  hero:"col gap-3 py-6",
  stack:"col gap-3",
  strip:"row gap-2 scroll-x nosh",
  hr:"h-px bg-line nosh",
};
for(const k in PAT)PAT[k]=PAT[k].split(" ");
/* kits: one @name that drops in a whole little tree */
const KITS={
  navbar:'topbar > iconbtn > ico-menu ^ "Fernway" f-disp bold t-lg + iconbtn rel click-"Cart" > ico-shopping_bag + (abs pin-tr sz-4 r-full bg-acc fg-onacc mid t-2xs bold hidden*CART==0 > "{CART}")',
  search:'field > ico-search + "Search plants" grow + ico-tune fg-ink',
  chips:'strip > chip on "All" + chip "Indoor" + chip "Low light" + chip "Pet safe" + chip "Rare"',
  dock:'mobdock > (tab on*TAB==1 click-set-TAB=1 > ico-home solid*TAB==1 + "Home") + (tab on*TAB==2 click-set-TAB=2 > ico-search solid*TAB==2 + "Search") + (tab on*TAB==3 click-set-TAB=3 > ico-favorite solid*TAB==3 + "Saved") + (tab on*TAB==4 click-set-TAB=4 > ico-person solid*TAB==4 + "You")',
  card:'cardy > img-4:3 r-xl + lih2 t-lg + lip10 t-sm fg-mute + row btw vmid > "$48" bold t-lg + btn py-2 "Add"',
  listrow:'row gap-3 vmid py-3 bb b-line > ava + (col grow gap-0.5 > lih2 t-sm + lip4 t-xs fg-mute) + ico-chevron_right fg-mute',
  hero:'hero > pill "New season" + lih5 t-4xl + lip16 fg-mute + row gap-2 > btn "Shop now" + ghost "Learn more"',
  sheet:'sheet in-up > (row btw vmid > lih2 t-xl + ico-close fg-mute) + lip14 t-sm fg-mute + btn "Continue"',
  toast:'toast in-down > ico-check_circle solid fg-acc + "Added to cart" med grow + "Undo" semi fg-acc',
  fab:'fab in-pop > ico-add',
  login:'col gap-3 p-5 > lih3 t-2xl + field > "Email" ^ field > "Password" ^ btn "Sign in" + "Forgot password?" t-sm fg-pri self-c',
  stats:'g3 gap-2 > (cardy p-3 gap-0.5 > "128" f-disp t-2xl bold + "Plants" t-xs fg-mute)*3',
  empty:'col mid gap-3 p-8 t-c > (sz-16 r-full bg-pri/10 fg-pri mid > ico-potted_plant t-2xl) + lih3 t-xl + lip12 t-sm fg-mute + btn "Add a plant"',
};
const TS={"2xs":10,xs:12,sm:14,base:16,lg:18,xl:20,"2xl":24,"3xl":30,"4xl":36,"5xl":48,"6xl":60};
const RAD={none:"0",sm:"4px",md:"8px",lg:"12px",xl:"16px","2xl":"20px","3xl":"28px",full:"999px"};
const SHD={sm:"0 1px 2px rgb(0 0 0/.06),0 1px 3px rgb(0 0 0/.08)","":"0 1px 2px rgb(0 0 0/.05),0 6px 16px -4px rgb(0 0 0/.12)",lg:"0 2px 4px rgb(0 0 0/.06),0 16px 32px -8px rgb(0 0 0/.22)",xl:"0 4px 8px rgb(0 0 0/.06),0 28px 56px -12px rgb(0 0 0/.32)"};
const LH={none:1,tight:1.12,snug:1.3,normal:1.5,loose:1.75};
const TRK={tighter:"-0.04em",tight:"-0.02em",normal:"0",wide:"0.04em",wider:"0.08em"};
const LOFISH="0 0 0 1.5px var(--c-line)";
const FIX={
  row:{display:"flex","flex-direction":"row"},col:{display:"flex","flex-direction":"column"},wrap:{"flex-wrap":"wrap"},
  mid:{"align-items":"center","justify-content":"center"},vmid:{"align-items":"center"},btw:{"justify-content":"space-between"},aro:{"justify-content":"space-around"},
  end:{"justify-content":"flex-end"},grow:{flex:"1 1 0%"},nosh:{"flex-shrink":"0"},"self-s":{"align-self":"flex-start"},"self-c":{"align-self":"center"},"self-e":{"align-self":"flex-end"},
  abs:{position:"absolute"},rel:{position:"relative"},stick:{position:"sticky",top:"0"},inset:{position:"absolute",inset:"0"},
  "pin-t":{top:"0"},"pin-b":{bottom:"0"},"pin-l":{left:"0"},"pin-r":{right:"0"},"pin-x":{left:"0",right:"0"},"pin-y":{top:"0",bottom:"0"},
  "pin-tl":{top:"0",left:"0"},"pin-tr":{top:"0",right:"0"},"pin-bl":{bottom:"0",left:"0"},"pin-br":{bottom:"0",right:"0"},
  clip:{overflow:"hidden"},"scroll-x":{"overflow-x":"auto","scrollbar-width":"none"},"scroll-y":{"overflow-y":"auto","scrollbar-width":"none"},hide:{display:"none"},hidden:{display:"none"},
  it:{"font-style":"italic"},up:{"text-transform":"uppercase"},nowrap:{"white-space":"nowrap"},trunc:{"white-space":"nowrap",overflow:"hidden","text-overflow":"ellipsis"},
  thin:{"font-weight":"200"},light:{"font-weight":"300"},med:{"font-weight":"500"},semi:{"font-weight":"600"},bold:{"font-weight":"700"},black:{"font-weight":"800"},
  "f-disp":{"font-family":"var(--f-disp)"},"f-body":{"font-family":"var(--f-body)"},"f-btn":{"font-family":"var(--f-btn)"},"f-mono":{"font-family":"'Geist Mono',monospace"},"f-serif":{"font-family":"'Fraunces',Georgia,serif"},
  "t-c":{"text-align":"center","--tj":"center"},"t-r":{"text-align":"right","--tj":"flex-end"},"t-l":{"text-align":"left","--tj":"flex-start"},
  b:{"border-width":"1px","border-style":"solid"},bt:{"border-top-width":"1px","border-top-style":"solid"},bb:{"border-bottom-width":"1px","border-bottom-style":"solid"},
  bl:{"border-left-width":"1px","border-left-style":"solid"},br:{"border-right-width":"1px","border-right-style":"solid"},dash:{"border-style":"dashed"},
  "blur-bg":c=>c.lofi?{}:{"backdrop-filter":"blur(18px) saturate(1.6)","-webkit-backdrop-filter":"blur(18px) saturate(1.6)"},
  lift:c=>({transform:"translateY(-2px)","box-shadow":c.lofi?LOFISH:SHD.lg}),shrink:{transform:"scale(.96)"},pop:{transform:"scale(1.05)"},dim:{opacity:".5"},
  "bg-none":{background:"none"},"bg-grad":{"background-image":"linear-gradient(135deg,var(--c-pri),var(--c-acc))"},
};
const col=(r,a)=>a?`color-mix(in srgb,var(--c-${r}) ${a}%,transparent)`:`var(--c-${r})`;
const SP=v=>{if(v==="px")return"1px";if(v==="auto")return"auto";const a=v.match(/^\[(.+)\]$/);if(a)return a[1];return /^\d+(\.\d+)?$/.test(v)?(+v*4)+"px":null;};
const SZ=v=>{if(v==="full")return"100%";if(v==="fit")return"fit-content";const f=v.match(/^(\d+)\/(\d+)$/);if(f&&+f[2])return r3(+f[1]/+f[2]*100)+"%";return SP(v);};
const r3=v=>Math.round(v*1000)/1000;
const SPP={p:["padding"],px:["padding-left","padding-right"],py:["padding-top","padding-bottom"],pt:["padding-top"],pr:["padding-right"],pb:["padding-bottom"],pl:["padding-left"],
  m:["margin"],mx:["margin-left","margin-right"],my:["margin-top","margin-bottom"],mt:["margin-top"],mr:["margin-right"],mb:["margin-bottom"],ml:["margin-left"],gap:["gap"]};
const SZP={w:["width"],h:["height"],sz:["width","height"],minw:["min-width"],minh:["min-height"],maxw:["max-width"],maxh:["max-height"]};
const RADP={r:["border-radius"],rt:["border-top-left-radius","border-top-right-radius"],rb:["border-bottom-left-radius","border-bottom-right-radius"],rl:["border-top-left-radius","border-bottom-left-radius"],rr:["border-top-right-radius","border-bottom-right-radius"]};
const obj=(props,v)=>Object.fromEntries(props.map(p=>[p,v]));
const TWSH=[50,100,200,300,400,500,600,700,800,900,950];
const TWC=Object.fromEntries(Object.entries({
slate:"f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617",
gray:"f9fafb f3f4f6 e5e7eb d1d5db 9ca3af 6b7280 4b5563 374151 1f2937 111827 030712",
zinc:"fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3f3f46 27272a 18181b 09090b",
neutral:"fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a",
stone:"fafaf9 f5f5f4 e7e5e4 d6d3d1 a8a29e 78716c 57534e 44403c 292524 1c1917 0c0a09",
red:"fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a",
orange:"fff7ed ffedd5 fed7aa fdba74 fb923c f97316 ea580c c2410c 9a3412 7c2d12 431407",
amber:"fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03",
yellow:"fefce8 fef9c3 fef08a fde047 facc15 eab308 ca8a04 a16207 854d0e 713f12 422006",
lime:"f7fee7 ecfccb d9f99d bef264 a3e635 84cc16 65a30d 4d7c0f 3f6212 365314 1a2e05",
green:"f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16",
emerald:"ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22",
teal:"f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e",
cyan:"ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344",
sky:"f0f9ff e0f2fe bae6fd 7dd3fc 38bdf8 0ea5e9 0284c7 0369a1 075985 0c4a6e 082f49",
blue:"eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554",
indigo:"eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b",
violet:"f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065",
purple:"faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764",
fuchsia:"fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e",
pink:"fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724",
rose:"fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519"}).map(([k,v])=>[k,Object.fromEntries(v.split(" ").map((h,i)=>[TWSH[i],"#"+h]))]));
const TWPROP={bg:"background-color",fg:"color",text:"color",b:"border-color",border:"border-color",bt:"border-top-color",bb:"border-bottom-color",outline:"outline-color",fill:"--pf",stroke:"--ps",accent:"accent-color"};
const TWRX=/^(bg|fg|text|b|border|bt|bb|outline|fill|stroke|accent)-([a-z]+)(?:-(\d{2,3}))?(?:\/(\d{1,3}))?$/;
function twColor(tok,lofi){const m=tok.match(TWRX);if(!m)return null;let c;
  if(m[3]){if(!TWC[m[2]]||!TWC[m[2]][+m[3]])return null;c=TWC[m[2]][+m[3]];if(lofi&&!/^(slate|gray|zinc|neutral|stone)$/.test(m[2]))c=TWC.neutral[+m[3]];}
  else if(m[2]==="black")c="#000000";else if(m[2]==="white")c="#ffffff";else if(m[2]==="transparent")c="transparent";else if(m[2]==="current")c="currentColor";else return null;
  if(m[4]&&c[0]==="#"){const a=Math.round(Math.min(100,+m[4])*2.55).toString(16).padStart(2,"0");c+=a;}
  return{prop:TWPROP[m[1]],c};}
function util(tok,ctx){let m;{const tw=twColor(tok,ctx&&ctx.lofi);if(tw)return{[tw.prop]:tw.c};}if((m=tok.match(/^at-(-?\d+),(-?\d+)$/)))return{position:"absolute",left:m[1]+"px",top:m[2]+"px"};
  if(FIX[tok])return typeof FIX[tok]==="function"?FIX[tok](ctx):FIX[tok];
  if((m=tok.match(/^(-?)(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap)-(.+)$/))){const v=SP(m[3]);if(v===null||(m[1]&&(m[2][0]!=="m"||v==="auto")))return null;return obj(SPP[m[2]],(m[1]||"")+v);}
  if((m=tok.match(/^(w|h|sz|minw|minh|maxw|maxh)-(.+)$/))){const v=SZ(m[2]);return v===null?null:obj(SZP[m[1]],v);}
  if((m=tok.match(/^(bg|fg|b|bt|bb)-([a-z]+)(?:\/(\d+))?$/))&&ROLE.has(m[2])){const c=col(m[2],m[3]&&clamp(+m[3],0,100));return m[1]==="bg"?{"background-color":c}:m[1]==="fg"?{color:c}:{"border-color":c};}
  if((m=tok.match(/^b-(\d)$/)))return{"border-width":m[1]+"px","border-style":"solid"};
  if((m=tok.match(/^t-(.+)$/))){if(TS[m[1]])return{"font-size":TS[m[1]]+"px"};const a=m[1].match(/^\[(.+)\]$/);return a?{"font-size":a[1]}:null;}
  if((m=tok.match(/^(r|rt|rb|rl|rr)(?:-(.+))?$/))){const v=radv(m[2]);return v?obj(RADP[m[1]],v):null;}
  if((m=tok.match(/^sh(?:-(.+))?$/))){const k=m[1]||"";if(k==="0")return{"box-shadow":"none"};if(!(k in SHD))return null;return{"box-shadow":ctx.lofi?LOFISH:SHD[k]};}
  if((m=tok.match(/^op-(\d+)$/)))return{opacity:String(clamp(+m[1],0,100)/100)};
  if((m=tok.match(/^z-(\d+)$/)))return{"z-index":m[1]};
  if((m=tok.match(/^rot-(-?\d+)$/)))return{rotate:m[1]+"deg"};
  if((m=tok.match(/^g([1-6])$/)))return{display:"grid","grid-template-columns":`repeat(${m[1]},minmax(0,1fr))`};
  if((m=tok.match(/^dl-(\d+)$/)))return{"--dl":m[1]+"ms"};
  if((m=tok.match(/^dur-(\d+)$/)))return{"--dur":m[1]+"ms","transition-duration":m[1]+"ms"};
  if((m=tok.match(/^blur-(\d+)$/)))return{filter:`blur(${m[1]}px)`};
  if((m=tok.match(/^ratio-(\d+):(\d+)$/)))return{"aspect-ratio":`${m[1]}/${m[2]}`};
  if((m=tok.match(/^lh-(.+)$/))&&LH[m[1]])return{"line-height":String(LH[m[1]])};
  if((m=tok.match(/^trk-(.+)$/))&&TRK[m[1]])return{"letter-spacing":TRK[m[1]]};
  if((m=tok.match(/^clamp(\d)$/)))return{display:"-webkit-box","-webkit-line-clamp":m[1],"-webkit-box-orient":"vertical",overflow:"hidden"};
  return null;}

const BP={sm:640,md:768,lg:1024,xl:1280,"2xl":1536};
const VARIANTS=/^(dark|light|lo|hi|mob|tab|desk|hov|prs|foc|on|sm|md|lg|xl|2xl):(.+)$/;
const STATES=new Set(["hov","prs","foc","on"]);
function newR(){return{base:{},hov:{},prs:{},foc:{},on:{},content:null,anim:null,loop:null,stg:false,isOn:false,solid:false,grab:false,unknown:[],click:[],swipe:{},sens:{},delay:0,tr:null};}
function navOk(r){return r==="back"||!!screenBy(r);}
function actOk(a){return a==="back"||a==="play"||/^(toggle|inc|dec|show|hide)-[A-Za-z_]\w*$/.test(a)||/^set-[A-Za-z_]\w*=.+$/.test(a)||!!screenBy(a);}
/* returns true when the class means something (even if its variant is switched off right now) */
function applyTok(tok,R,b,ctx,depth=0){let m;
  if(depth>6)return false;
  const cm=tok.match(/^(.+?)\*(!?[A-Za-z_]\w*(?:(?:==|!=|>=|<=|>|<).+)?)$/);
  if(cm){const base=cm[1],ok=evalCond(cm[2]);
    if(base==="show"){if(!ok)R[b].display="none";return true;}
    if(base==="hidden"||base==="hide"){if(ok)R[b].display="none";return true;}
    return ok?applyTok(base,R,b,ctx,depth+1):applyTok(base,newR(),"base",ctx,depth+1);}
  if((m=tok.match(/^src-(.+)$/))){if(!srcOk(m[1]))return false;R.src=m[1];if(!R.content)R.content={k:"img"};return true;}
  if((m=tok.match(/^f-\[(.+)\]$/))){const f=m[1].replace(/_/g," ");ensureFont(f);Object.assign(R[b],{"font-family":"'"+f+"',var(--f-body)"});return true;}
  if((m=tok.match(/^path-(.+)$/))){const pd=pathOf(m[1]);if(!pd)return false;R.content={k:"path",d:pd.d,vb:pd.vb};return true;}
  if((m=tok.match(/^sw-(\d+(?:\.\d+)?)$/))){R[b]["--sw"]=m[1]+"px";return true;}
  if(tok==="draw"){R.pdraw=true;return true;}
  if((m=tok.match(/^click-delay-(\d+)$/))){R.delay=+m[1];return true;}
  if((m=tok.match(/^click-(.+)$/))){if(!actOk(m[1]))return false;R.click.push(m[1]);return true;}
  if((m=tok.match(/^(sl|sr|su|sd)-(\d)$/))){R.sens[m[1]]=+m[2];return true;}
  if((m=tok.match(/^(sl|sr|su|sd)-(.+)$/))){if(!navOk(m[2]))return false;R.swipe[m[1]]=m[2];return true;}
  if((m=tok.match(/^tr-(fade|up|down|push|back|none)$/))){R.tr=m[1];return true;}
  if((m=tok.match(VARIANTS))){const v=m[1],rest=m[2];
    const off=(v==="dark"&&!ctx.dark)||(v==="light"&&ctx.dark)||(v==="lo"&&!ctx.lofi)||(v==="hi"&&ctx.lofi)||(v==="mob"&&ctx.dev!=="mobile")||(v==="desk"&&ctx.dev==="mobile")||(v==="tab"&&ctx.dev!=="tablet")||(BP[v]!==undefined&&(ctx.w||390)<BP[v]);
    if(off)return applyTok(rest,newR(),"base",ctx,depth+1);
    return applyTok(rest,R,STATES.has(v)?v:b,ctx,depth+1);}
  if(tok[0]==='"'){R.content={k:"text",text:tok.replace(/^"|"$/g,"")};return true;}
  if((m=tok.match(/^li([ph])(\d+)$/))){const n=clamp(+m[2],1,200);R.content={k:"lorem",n,h:m[1]==="h"};if(m[1]==="h")["f-disp","t-2xl","bold","lh-tight","trk-tight"].forEach(t=>applyTok(t,R,b,ctx,depth+1));return true;}
  if((m=tok.match(/^img(?:-(\d+):(\d+))?$/))){R.content={k:"img"};Object.assign(R[b],{"aspect-ratio":m[1]?`${m[1]}/${m[2]}`:"4/3",width:"100%"});return true;}
  if((m=tok.match(/^ico-([a-z0-9_]+)$/))){R.content={k:"ico",name:m[1]};return true;}
  if(tok==="solid"){R.solid=true;return true;}
  if(tok==="on"){R.isOn=true;return true;}
  if(tok==="stg"){R.stg=true;return true;}
  if(tok==="grab"){R.grab=true;return true;}
  if(PAT[tok]){PAT[tok].forEach(t=>applyTok(t,R,b,ctx,depth+1));return true;}
  if((m=tok.match(/^in-(fade|up|down|left|right|pop|blur)$/))){R.anim=m[1];return true;}
  if((m=tok.match(/^loop-(pulse|float|spin|wiggle|bounce)$/))){R.loop=m[1];return true;}
  const d=util(tok,ctx);if(d){Object.assign(R[b],d);return true;}
  return false;}
function compile(n,ctx){const R=newR();for(const t of n.t){const ok=applyTok(t,R,"base",ctx);if(UCLS.has(t))(R.ucls||(R.ucls=[])).push(t);else if(!ok)R.unknown.push(t);}return R;}
const strip=t=>t.replace(/^((dark|light|lo|hi|mob|tab|desk|hov|prs|foc|on|sm|md|lg|xl|2xl):)+/,"");
function valid(tok){const b=tok.replace(/\*\d+$/,"");if(UCLS.has(b))return true;if(/^@/.test(b))return!!KITS[b.slice(1)];if(/^\*\d+$/.test(tok))return true;
  return applyTok(b,newR(),"base",{dark:false,lofi:false,dev:"mobile"});}
function catOf(t){if(/^at-/.test(t))return"layout";if(/\*!?[A-Za-z_]/.test(t))return"data";if(/^(click-|s[lrud]-|tr-)/.test(strip(t)))return"act";const b=strip(t).replace(/\*\d+$/,"");
  if(b[0]==='"'||/^(li[ph]\d+|img(-\d+:\d+)?|ico-.+|solid|src-.+|path-.+)$/.test(b))return"content";if(/^sw-|^draw$/.test(b))return"color";
  if(b[0]==="@")return"kit";if(PAT[b])return"pat";
  if(/^(in-|loop-|dl-|dur-)|^(stg|lift|shrink|pop|dim|on)$/.test(b))return"motion";
  if(/^(bg|fg|b|bt|bb|text|border|outline|fill|accent)-|^op-|^(sh|blur)/.test(b)||b==="b")return"color";
  if(/^(t-|lh-|trk-|f-)|^(thin|light|med|semi|bold|black|it|up|nowrap|trunc|clamp\d)$/.test(b))return"type";
  if(/^-?(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|w|h|sz|minw|minh|maxw|maxh|r|rt|rb)-/.test(b))return"space";
  return"layout";}

/* ── expression parser: a > b + c ^ d, (group)*3, @kit, "text" ── */
const LEXRX=/[^\s()>+^"|]*\*!?[A-Za-z_]\w*(?:(?:==|!=|>=|<=|>|<)[^\s()+^"|]+)?|[^\s()>+^"]*"[^"]*"?|\)(?:\*\d+)?|\(|[>+^]|[^\s()>+^"]+/g;
function lex(src){return src.match(LEXRX)||[];}
function ast(T){let i=0;
  function seq(){const top=[],stack=[top];let last=null;
    while(i<T.length&&T[i][0]!==")"){
      if(/^[>+^]$/.test(T[i])){const op=T[i++];if(op===">"&&last){stack.push(last.kids);last=null;}else if(op==="^"&&stack.length>1){stack.pop();last=null;}continue;}
      let item;
      if(T[i]==="("){i++;item={items:seq(),n:1,kids:[]};if(i<T.length){const m=T[i].match(/^\)\*(\d+)$/);if(m)item.n=clamp(+m[1],1,40);i++;}}
      else{const t=[];let n=1;
        while(i<T.length&&!/^[>+^(]$/.test(T[i])&&T[i][0]!==")"){let x=T[i++];
          if(/^\*\d+$/.test(x)){n=+x.slice(1);continue;}
          if(x[0]!=='"'){const m=x.match(/^(.+)\*(\d+)$/);if(m){x=m[1];n=+m[2];}}
          t.push(x);}
        if(!t.length)continue;
        item={t,n:clamp(n,1,40),kids:[]};}
      stack[stack.length-1].push(item);last=item;}
    return top;}
  const out=[];while(i<T.length){out.push(...seq());if(i<T.length)i++;}
  return out;}
const KAST={};const kitAst=k=>KAST[k]||(KAST[k]=ast(lex(KITS[k])));
let BUDGET=0;
function inst(items,depth){const out=[];if(depth>10)return out;
  for(const it of items)for(let r=0;r<it.n;r++){if(BUDGET<=0)break;let nodes;
    if(it.items)nodes=inst(it.items,depth+1);
    else{const kit=it.t.find(x=>x[0]==="@"&&KITS[x.slice(1)]);
      if(kit){nodes=inst(kitAst(kit.slice(1)),depth+1);const extra=it.t.filter(x=>x!==kit);if(nodes[0])nodes[0].t.push(...extra);}
      else{nodes=[{id:nid(),t:it.t.slice(),k:[]}];BUDGET--;}}
    if(it.kids.length&&nodes.length)nodes[nodes.length-1].k.push(...inst(it.kids,depth+1));
    out.push(...nodes);}
  return out;}
function build(src){BUDGET=400;return inst(ast(Array.isArray(src)?src:lex(src)),0);}
/* ── v4: canvas patterns, more kits ── */
Object.assign(FIX,{dots:{"background-image":"radial-gradient(var(--c-line) 1.2px,transparent 1.4px)","background-size":"18px 18px"}});
Object.assign(PAT,{
  board:"rel clip dots bg-sur w-full nosh r-xl b b-line",
  note:"abs col gap-1 p-3 w-44 bg-acc/20 fg-ink r-sm sh t-sm",
  frame:"abs col gap-2 p-4 r-xl bg-card b b-line sh-sm",
  sw:"sz-12 r-lg sh-sm nosh",
  wire:"b dash b-line r-lg",
  bubble:"self-s maxw-64 px-4 py-2.5 r-2xl bg-card b b-line t-sm",
  me:"self-e maxw-64 px-4 py-2.5 r-2xl bg-pri fg-onpri t-sm",
});
for(const k of ["board","note","frame","sw","wire","bubble","me"])if(typeof PAT[k]==="string")PAT[k]=PAT[k].split(" ");
const CANVAS_ITEMS='(note at-40,40 rot--2 > "Moodboard" semi + lip10 t-xs) + (img-4:3 at-48,210 w-56 r-xl sh-lg rot-2) + (frame at-330,36 w-72 > "Palette" t-2xs semi up trk-wide fg-mute + (row gap-2 > (sw bg-pri) + (sw bg-acc) + (sw bg-ink) + (sw bg-card b b-line))) + (frame at-330,190 w-72 > "Type" t-2xs semi up trk-wide fg-mute + "Aa Display" f-disp t-3xl bold lh-tight + "Body copy, quiet and calm" t-sm fg-mute) + (frame at-660,36 w-64 > "Components" t-2xs semi up trk-wide fg-mute + btn "Primary" + ghost "Secondary" + (row gap-2 > chip on "On" + chip "Off")) + (note at-680,330 rot-2 bg-pri/15 > "Next" semi + lip6 t-xs)';
Object.assign(KITS,{
  canvas:'board h-120 > '+CANVAS_ITEMS,
  flow:'board h-60 > (frame at-24,40 w-36 mid > ico-login fg-pri + "Sign in" semi t-sm) + (h-0.5 w-16 bg-ink/30 at-172,88) + (frame at-240,40 w-36 mid > ico-home fg-pri + "Home" semi t-sm) + (h-0.5 w-16 bg-ink/30 at-388,88) + (frame at-456,40 w-36 mid > ico-shopping_bag fg-pri + "Cart" semi t-sm) + (note at-250,160 rot--1 > "Empty cart?" semi + lip6 t-xs)',
  skel:'col gap-2 p-4 wire > (h-3 w-1/2 r-full bg-ink/15) + (h-2 w-full r-full bg-ink/10)*3 + (h-24 r-md bg-ink/5 mid > ico-image fg-mute)',
  tabs:'row p-1 r-xl bg-ink/5 gap-1 > (grow mid py-2 r-lg bg-card sh-sm semi t-sm > "Overview") + (grow mid py-2 r-lg fg-mute t-sm med > "Activity") + (grow mid py-2 r-lg fg-mute t-sm med > "Settings")',
  switch:'row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*ON click-toggle-ON > sz-5 r-full bg-card sh-sm ml-auto*ON',
  settings:'col > (row btw vmid py-3 bb b-line > (row vmid gap-3 > ico-notifications fg-mute + "Notifications" med t-sm) + (row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*NOTIF click-toggle-NOTIF > sz-5 r-full bg-card sh-sm ml-auto*NOTIF)) + (row btw vmid py-3 bb b-line > (row vmid gap-3 > ico-sync fg-mute + "Sync" med t-sm) + (row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*SYNC click-toggle-SYNC > sz-5 r-full bg-card sh-sm ml-auto*SYNC)) + (row btw vmid py-3 > (row vmid gap-3 > ico-science fg-mute + "Beta features" med t-sm) + (row vmid w-11 h-6 px-0.5 r-full nosh bg-ink/15 bg-pri*BETA click-toggle-BETA > sz-5 r-full bg-card sh-sm ml-auto*BETA))',
  profile:'col mid gap-2 py-6 t-c > ava sz-20 + lih2 t-xl bold + lip6 t-sm fg-mute + (row gap-6 mt-2 > (col mid > "248" bold t-lg + "Posts" t-xs fg-mute) + (col mid > "12k" bold t-lg + "Followers" t-xs fg-mute) + (col mid > "310" bold t-lg + "Following" t-xs fg-mute)) + (row gap-2 mt-2 > btn "Follow" + ghost "Message")',
  pricing:'g3 gap-4 > (cardy p-6 gap-3 > "Starter" semi fg-mute + "$0" f-disp t-4xl bold + lip12 t-sm fg-mute + ghost "Choose") + (cardy p-6 gap-3 b b-pri > pill "Popular" + "Pro" semi fg-mute + "$12" f-disp t-4xl bold + lip12 t-sm fg-mute + btn "Choose") + (cardy p-6 gap-3 > "Team" semi fg-mute + "$29" f-disp t-4xl bold + lip12 t-sm fg-mute + ghost "Choose")',
  form:'col gap-3 > lih3 t-2xl bold + (col gap-1 > "Name" t-xs semi fg-mute + field > "Sam Rivera") + (col gap-1 > "Email" t-xs semi fg-mute + field > "sam@mail.com") + (row vmid gap-2 t-sm > (sz-5 r-md bg-pri fg-onpri mid > ico-check t-xs) + "I agree to the terms") + btn "Create account"',
  post:'cardy gap-3 > (row vmid gap-3 > ava sz-9 + (col grow > lih2 t-sm semi + "2h ago" t-xs fg-mute) + ico-more_horiz fg-mute) + lip18 t-sm + img-4:3 r-xl + (row gap-5 fg-mute t-sm > (row vmid gap-1 > ico-favorite + "128") + (row vmid gap-1 > ico-chat_bubble + "14") + (row vmid gap-1 > ico-share + "Share"))',
  chat:'col gap-2 > bubble > lip9 ^ me > lip6 ^ bubble > lip5 ^ (row vmid gap-2 mt-2 > field grow > "Message…" ^ iconbtn bg-pri fg-onpri > ico-send)',
  modal:'abs inset z-30 mid p-6 bg-ink/40 > (cardy p-6 gap-3 w-full maxw-80 in-pop > (sz-12 r-full bg-pri/10 fg-pri mid > ico-celebration t-xl) + lih3 t-xl bold + lip14 t-sm fg-mute + (row gap-2 mt-2 > ghost grow "Later" + btn grow "Okay"))',
  sidebar:'col gap-1 w-60 p-4 br b-line h-full nosh > (row vmid gap-2 px-2 pb-4 > (sz-8 r-lg bg-pri fg-onpri mid > ico-spa) + "Fernway" f-disp bold) + (row vmid gap-3 px-3 py-2 r-lg bg-pri/10 fg-pri semi t-sm > ico-dashboard + "Dashboard") + (row vmid gap-3 px-3 py-2 r-lg fg-mute t-sm hov:bg-ink/5 > ico-inventory_2 + "Orders") + (row vmid gap-3 px-3 py-2 r-lg fg-mute t-sm hov:bg-ink/5 > ico-group + "Customers") + (row vmid gap-3 px-3 py-2 r-lg fg-mute t-sm hov:bg-ink/5 > ico-settings + "Settings")',
  table:'cardy p-0 gap-0 clip > (row px-4 py-2.5 bb b-line t-xs semi fg-mute up trk-wide > "Name" grow + "Status" w-24 + "Total" w-20 t-r) + (row vmid px-4 py-3 bb b-line t-sm > lih2 grow + (w-24 > pill "Paid") + "$48" w-20 t-r semi)*3',
  onboard:'col mid gap-4 p-8 t-c > img-1:1 w-56 r-3xl + lih4 t-2xl bold + lip14 fg-mute + (row gap-1.5 > (w-6 h-2 r-full bg-pri) + (sz-2 r-full bg-ink/20)*2) + btn w-full "Next"',
  media:'cardy gap-4 > img-1:1 r-xl + (row btw vmid > (col > lih2 t-lg bold + lih2 t-sm fg-mute) + ico-favorite solid fg-pri) + (col gap-1 > (h-1 r-full bg-ink/10 > h-1 w-1/2 r-full bg-pri) + (row btw t-2xs fg-mute > "1:42" + "3:28")) + (row aro vmid > ico-shuffle fg-mute + ico-skip_previous t-2xl + (sz-14 r-full bg-pri fg-onpri mid > ico-pause solid t-2xl) + ico-skip_next t-2xl + ico-repeat fg-mute)',
  steps:'row vmid gap-2 > (sz-7 r-full bg-pri fg-onpri mid t-xs bold > "1") + (h-0.5 grow bg-pri) + (sz-7 r-full bg-pri fg-onpri mid t-xs bold > "2") + (h-0.5 grow bg-line) + (sz-7 r-full b b-line fg-mute mid t-xs bold > "3")',
  banner:'row vmid gap-3 p-4 r-2xl bg-grad fg-onpri > ico-local_shipping t-2xl + (col grow > "Free shipping" semi + lip6 t-xs op-80) + ico-arrow_forward',
  kanban:'row gap-4 scroll-x > (col gap-2 w-64 nosh p-3 r-2xl bg-ink/5 > (row btw vmid > lih2 semi t-sm + "3" t-xs fg-mute) + (cardy p-3 gap-1 > lih3 t-sm semi + lip6 t-xs fg-mute)*3)*3',
  gallery:'g3 gap-2 > (img-1:1 r-lg)*6',
  footer:'row btw vmid px-16 py-8 bt b-line t-sm fg-mute > "© 2026 Fernway" + (row gap-6 > "About" + "Help" + "Privacy" + "Terms")',
});
const DEVS={phone:{dev:"mobile",w:390,h:844,ico:"smartphone",label:"Phone"},tablet:{dev:"tablet",w:820,h:1180,ico:"tablet_mac",label:"Tablet"},desktop:{dev:"desktop",w:1280,h:800,ico:"desktop_windows",label:"Desktop"},canvas:{dev:"canvas",w:1440,h:900,ico:"draw",label:"Canvas"}};
const devKey=d=>d==="mobile"?"phone":DEVS[d]?d:"phone";
const devIco=d=>(DEVS[devKey(d)]||DEVS.phone).ico;
const NEWSRC={
  phone:'screen > @navbar + (col gap-4 px-5 pb-32 > lih3 t-3xl + lip20 fg-mute) + @dock',
  tablet:'screen > @navbar + (col gap-6 px-8 py-6 > @hero + (g2 gap-4 > @card*2))',
  desktop:'screen > @navbar + (col gap-6 px-16 py-12 > @hero + (g3 gap-5 > @card*3))',
  canvas:'screen rel dots > '+CANVAS_ITEMS,
};
/* ── v4: more brand themes; mode picks light or dark when chosen ── */
Object.assign(THEMES,{
  plain:{name:"Plain",mode:"light",disp:"'Inter'",body:"'Inter'",btn:"'Inter'",
    light:{sur:"#FFFFFF",card:"#FFFFFF",ink:"#0A0A0A",mute:"#6B6B6F",line:"#E5E5E7",pri:"#111111",onpri:"#FFFFFF",acc:"#2563EB",onacc:"#FFFFFF"},
    dark:{sur:"#0A0A0A",card:"#161616",ink:"#F5F5F5",mute:"#A1A1A6",line:"#2A2A2D",pri:"#F5F5F5",onpri:"#0A0A0A",acc:"#60A5FA",onacc:"#0A0A0A"}},
  midnight:{name:"Midnight",mode:"dark",disp:"'Geist'",body:"'Geist'",
    light:{sur:"#F5F6F8",card:"#FFFFFF",ink:"#0B0D12",mute:"#5F6573",line:"#E1E4EA",pri:"#3B5BFD",onpri:"#FFFFFF",acc:"#14B8A6",onacc:"#FFFFFF"},
    dark:{sur:"#07080B",card:"#111319",ink:"#ECEEF3",mute:"#8A90A0",line:"#22262F",pri:"#6E8BFF",onpri:"#07080B",acc:"#2DD4BF",onacc:"#04201C"}},
  mono:{name:"Mono",mode:"light",disp:"'IBM Plex Mono'",body:"'IBM Plex Sans'",btn:"'IBM Plex Mono'",
    light:{sur:"#F2F2F0",card:"#FFFFFF",ink:"#111111",mute:"#6E6E6A",line:"#D6D6D2",pri:"#111111",onpri:"#F2F2F0",acc:"#FF4F00",onacc:"#FFFFFF"},
    dark:{sur:"#111111",card:"#1B1B1B",ink:"#EDEDEA",mute:"#8E8E89",line:"#2E2E2C",pri:"#EDEDEA",onpri:"#111111",acc:"#FF6A26",onacc:"#111111"}},
  paper:{name:"Paper",mode:"light",disp:"'Newsreader'",body:"'Source Serif 4'",btn:"'Inter'",
    light:{sur:"#F7F3EA",card:"#FFFDF8",ink:"#2B2620",mute:"#7D7366",line:"#E4DCCB",pri:"#2B2620",onpri:"#F7F3EA",acc:"#B4532A",onacc:"#FFFFFF"},
    dark:{sur:"#1A1714",card:"#24201B",ink:"#EFE7DA",mute:"#A89C8B",line:"#3A332B",pri:"#EFE7DA",onpri:"#1A1714",acc:"#E08A5F",onacc:"#1A1714"}},
  neon:{name:"Neon",mode:"dark",disp:"'Unbounded'",body:"'Inter'",
    light:{sur:"#F7F7F2",card:"#FFFFFF",ink:"#101010",mute:"#666660",line:"#E2E2DA",pri:"#101010",onpri:"#D4FF3A",acc:"#FF2D87",onacc:"#FFFFFF"},
    dark:{sur:"#0B0B0C",card:"#151517",ink:"#F4F4F0",mute:"#8D8D88",line:"#26262A",pri:"#D4FF3A",onpri:"#0B0B0C",acc:"#FF4FA0",onacc:"#0B0B0C"}},
  ocean:{name:"Ocean",mode:"light",disp:"'Outfit'",body:"'Outfit'",
    light:{sur:"#F1F8F9",card:"#FFFFFF",ink:"#0B2A33",mute:"#557079",line:"#D3E6EA",pri:"#0E7490",onpri:"#FFFFFF",acc:"#F97362",onacc:"#FFFFFF"},
    dark:{sur:"#061A20",card:"#0D262E",ink:"#E2F3F6",mute:"#86A7B0",line:"#1C3A43",pri:"#38BDD8",onpri:"#061A20",acc:"#FF8D7E",onacc:"#1F0806"}},
  rose:{name:"Rose",mode:"light",disp:"'Playfair Display'",body:"'DM Sans'",
    light:{sur:"#FCF6F6",card:"#FFFFFF",ink:"#2A1619",mute:"#86686D",line:"#F0DCDE",pri:"#BE3455",onpri:"#FFFFFF",acc:"#C08A2D",onacc:"#FFFFFF"},
    dark:{sur:"#170C0E",card:"#221316",ink:"#F8E9EB",mute:"#B4949A",line:"#3B2328",pri:"#FF7A98",onpri:"#170C0E",acc:"#F2C46D",onacc:"#1E1404"}},
  dusk:{name:"Dusk",mode:"dark",disp:"'Sora'",body:"'Manrope'",
    light:{sur:"#F7F5FA",card:"#FFFFFF",ink:"#1A1625",mute:"#6C6680",line:"#E3DFEC",pri:"#5B3CC4",onpri:"#FFFFFF",acc:"#F2763A",onacc:"#FFFFFF"},
    dark:{sur:"#110E1A",card:"#1A1626",ink:"#EEEAF7",mute:"#9A93AE",line:"#2D2740",pri:"#A88BFF",onpri:"#110E1A",acc:"#FF9A5C",onacc:"#1E0C02"}},
});
function useTheme(k){S.theme=k;const m=THEMES[k].mode;if(m)S.dark=m==="dark";}
/* ── v5: breakpoints, user classes and CSS, free screens ── */
var UCLS=new Set();
const USER={pats:{},kits:{},css:""};
const BPS=[["2xl",1536],["xl",1280],["lg",1024],["md",768],["sm",640]];
const bpOf=w=>{for(const[k,v]of BPS)if(w>=v)return k;return"base";};
const devFor=w=>w<600?"mobile":w<1024?"tablet":"desktop";
Object.assign(KITS,{
  nav:'row btw vmid px-5 md:px-12 py-4 bb b-line bg-sur > "Fernway" f-disp bold t-lg + (hide md:row gap-6 t-sm fg-mute > "Shop" + "About" + "Journal") + (row vmid gap-2 > (hide md:row > ghost py-2 "Sign in") + (iconbtn md:hide > ico-menu))',
  section:'col md:row gap-6 md:gap-10 md:vmid px-5 md:px-12 py-10 > (col gap-3 grow > pill "Feature" + lih4 t-3xl md:t-4xl lg:t-5xl + lip18 fg-mute + (row gap-2 > btn "Get started" + ghost "Docs")) + (img-4:3 grow r-2xl)',
  features:'g1 sm:g2 lg:g3 gap-4 px-5 md:px-12 py-8 > (col gap-2 p-5 r-2xl bg-card b b-line > (sz-10 r-xl bg-pri/10 fg-pri mid > ico-bolt) + lih2 t-lg semi + lip12 t-sm fg-mute)*3',
  cards:'g1 sm:g2 lg:g3 gap-4 > @card*3',
  pricing:'g1 md:g3 gap-4 > (cardy p-6 gap-3 > "Starter" semi fg-mute + "$0" f-disp t-4xl bold + lip12 t-sm fg-mute + ghost "Choose") + (cardy p-6 gap-3 b b-pri > pill "Popular" + "Pro" semi fg-mute + "$12" f-disp t-4xl bold + lip12 t-sm fg-mute + btn "Choose") + (cardy p-6 gap-3 > "Team" semi fg-mute + "$29" f-disp t-4xl bold + lip12 t-sm fg-mute + ghost "Choose")',
  gallery:'g2 md:g3 lg:g4 gap-2 > (img-1:1 r-lg)*8',
  footer:'col md:row gap-4 md:btw md:vmid px-5 md:px-16 py-8 bt b-line t-sm fg-mute > "© 2026 Fernway" + (row wrap gap-6 > "About" + "Help" + "Privacy" + "Terms")',
});
NEWSRC.tablet='screen > @nav + @section + @features + @footer';
NEWSRC.desktop='screen > @nav + @section + @features + @footer';
const UST=document.head.appendChild(document.createElement("style"));UST.id="ucss";
/* user CSS: scope every selector to the prototype and turn .name into a usable class */
function scopeCSS(src){UCLS.clear();src=String(src||"").replace(/\/\*[\s\S]*?\*\//g,"");let out="";const stack=[],re=/([^{}]*)([{}])/g;let m;
  while((m=re.exec(src))){const txt=m[1];if(m[2]==="}"){out+=txt+"}";stack.pop();continue;}const sel=txt.trim();
    if(sel.startsWith("@")){stack.push(/^@(-webkit-)?keyframes/.test(sel)?"kf":"at");out+=sel+"{";continue;}
    if(stack.includes("kf")||stack.includes("rule")){stack.push("in");out+=txt+"{";continue;}
    stack.push("rule");out+=sel.split(",").map(p=>{p=p.trim().replace(/\.([A-Za-z_][\w-]*)/g,(_,c)=>{UCLS.add(c);return".u-"+c;});return /^(:root|body|html)$/.test(p)?":is(#world,#pStage) .dev":":is(#world,#pStage) .dev "+p;}).join(",")+"{";}
  return out;}
function applyUserCSS(){UST.textContent=scopeCSS(USER.css);}
const serNode=n=>{const t=n.t.length?n.t.join(" "):"col";return n.k.length?t+" > "+n.k.map(c=>c.k.length?"("+serNode(c)+")":serNode(c)).join(" + "):t;};
const UNAME=/^[a-z][a-z0-9-]*$/;
function defUser(name,body,kit){name=String(name||"").replace(/^@/,"").trim();body=String(body||"").trim();
  if(!UNAME.test(name)){log("names are lowercase, like hero-card","err");return false;}
  if(!body){log("give it some classes: :def "+name+" col gap-4 p-6","err");return false;}
  if(kit){if(KITS[name]&&!USER.kits[name]){log(`@${name} is a built-in kit`,"err");return false;}KITS[name]=body;USER.kits[name]=body;log(`@${name} is ready · type @${name}`,"ok");}
  else{if((PAT[name]||valid(name))&&!USER.pats[name]){log(`${name} is already a class`,"err");return false;}
    const bad=lex(body).filter(t=>!/^[>+^()]/.test(t)&&!valid(t)&&t!==name);if(bad.length){log(`not classes: ${bad.join(" ")}`,"err");return false;}
    PAT[name]=lex(body);USER.pats[name]=body;log(`${name} = ${body}`,"ok");}
  syncUser();return true;}
function undefUser(name){name=String(name||"").replace(/^@/,"").trim();
  if(USER.pats[name]){delete USER.pats[name];delete PAT[name];}else if(USER.kits[name]){delete USER.kits[name];delete KITS[name];}else{log(`${name} isn't one of yours`,"err");return false;}
  log(`removed ${name}`,"ok");syncUser();return true;}
function syncUser(){if(typeof VOCAB==="undefined")return;const list=[...Object.entries(USER.pats).map(([k,v])=>[k,"Yours: "+v]),...Object.keys(USER.kits).map(k=>["@"+k,"Your kit"]),...[...UCLS].map(c=>[c,"From your CSS"])];
  const i=VOCAB.findIndex(g=>g[0]==="Yours");if(i>=0)VOCAB.splice(i,1);if(list.length)VOCAB.unshift(["Yours",list]);
  FLAT.length=0;VOCAB.forEach(([g,l])=>l.forEach(([k,d])=>FLAT.push({k,d,g})));if(typeof renderCheat==="function")renderCheat();}
/* panel and toolbar markup */
document.querySelector(".ptabs").insertAdjacentHTML("beforeend",`<button data-tab="raw" aria-pressed="false">Raw</button>`);
$("#paneData").insertAdjacentHTML("afterend",`<div class="pane" id="paneRaw" hidden><div class="cscroll" id="rawBody"></div></div>`);
document.querySelector(".top-c").insertAdjacentHTML("afterbegin",`<button class="ib" id="addScr" title="New screen (:new)" aria-haspopup="true" aria-expanded="false"><span class="ms">add_box</span></button><span class="sep"></span>`);
document.body.insertAdjacentHTML("beforeend",`<div class="dock addpop" id="addPop" hidden><div class="dhead"><span>New screen</span><small>:new</small></div><div class="addlist">${Object.entries(DEVS).map(([k,d])=>`<button data-newdev="${k}"><span class="ms">${d.ico}</span>${d.label}<small>${d.w}×${d.h}</small></button>`).join("")}</div></div>`);
/* ── v7: paths ── */
const PATHS={
  wave:"M2 50 C 16 18, 34 18, 50 50 S 84 82, 98 50",
  loop:"M4 72 C 24 72, 28 18, 50 18 C 72 18, 72 56, 50 56 C 28 56, 34 88, 60 88 C 80 88, 90 62, 96 50",
  zigzag:"M2 72 L20 28 L38 72 L56 28 L74 72 L92 28",
  swoosh:"M2 82 C 30 88, 62 72, 98 14",
  scribble:"M4 62 C 14 18, 26 92, 36 46 S 56 8, 62 56 S 82 96, 96 34",
  arrow:"M4 50 L92 50 M70 28 L94 50 L70 72",
  underline:"M2 62 C 30 50, 70 50, 98 58",
  circle:"M50 6 A44 44 0 1 1 49.9 6",
  star:"M50 5 L61 38 L95 38 L67 58 L78 92 L50 72 L22 92 L33 58 L5 38 L39 38 Z",
  heart:"M50 88 C 20 66, 4 46, 14 25 C 24 8, 45 12, 50 28 C 55 12, 76 8, 86 25 C 96 46, 80 66, 50 88 Z",
  blob:"M50 8 C 76 6, 95 28, 90 52 C 86 78, 62 94, 40 90 C 16 86, 4 62, 10 38 C 15 18, 30 9, 50 8 Z",
  spark:"M50 4 C 52 40, 60 48, 96 50 C 60 52, 52 60, 50 96 C 48 60, 40 52, 4 50 C 40 48, 48 40, 50 4 Z"};
function pathOf(n){if(n[0]==='"'){const d=n.replace(/^"|"$/g,"").trim();return d&&/^[Mm]/.test(d)?{d,vb:"0 0 100 100"}:null;}
  const u=typeof S!=="undefined"&&S.paths&&S.paths[n];if(u)return u;return PATHS[n]?{d:PATHS[n],vb:"0 0 100 100"}:null;}


/* ── data ── */
const truthy=v=>v===true||(typeof v==="number"&&v!==0)||(typeof v==="string"&&v!==""&&v!=="false"&&v!=="0");
function parseVal(r){r=String(r).trim();if(r==="true")return true;if(r==="false")return false;if(r!==""&&isFinite(+r))return +r;return r.replace(/^"|"$/g,"");}
function evalCond(c){const m=c.match(/^(!?)([A-Za-z_]\w*)(?:(==|!=|>=|<=|>|<)(.+))?$/);if(!m)return false;const v=S.data[m[2]];let res;
  if(!m[3])res=truthy(v);
  else{const rv=parseVal(m[4]),lv=typeof rv==="number"?+v:typeof rv==="boolean"?truthy(v):v;
    res={"==":lv===rv,"!=":lv!==rv,">=":lv>=rv,"<=":lv<=rv,">":lv>rv,"<":lv<rv}[m[3]];}
  return m[1]?!res:res;}
const interp=s=>s.replace(/\{([A-Za-z_]\w*)\}/g,(_,k)=>k in S.data?String(S.data[k]):`{${k}}`);

/* ── document ── */
const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
function screen(name,dev,src){const P=DEVS[devKey(dev)];return{id:nid(),name,dev:P.dev,w:P.w,h:P.h,root:build(src)[0]};}
function sampleScreens(){return[
  screen("Home","mobile",'screen > @navbar + (col gap-5 px-5 pt-2 pb-32 > (col gap-1 > "Good morning, {NAME}" t-sm fg-mute + "Find your next plant" f-disp t-3xl bold lh-tight trk-tight) + @search + @chips + (cardy p-0 gap-0 clip > img-16:9 + (col gap-2 p-4 > pill "New in" + "The low-light collection" f-disp t-xl bold + lip14 t-sm fg-mute)) + (row btw vmid > "Popular" semi t-lg + "See all" t-sm semi fg-pri) + (g2 gap-3 stg > (cardy p-2.5 gap-2 in-up click-"Product" hov:lift prs:shrink > img-1:1 r-xl + (col px-1 > "Monstera" semi t-sm + "Low light" t-xs fg-mute) + (row btw vmid px-1 pb-1 > "$48" bold f-disp + (sz-8 r-full bg-pri fg-onpri mid > ico-add t-sm)))*4)) + @dock hidden*HIDEDOCK'),
  screen("Product","mobile",'screen sr-back > (rel nosh > img-4:5 + (abs pin-t pin-x row btw px-5 pt-14 > (iconbtn glass click-back > ico-arrow_back) + (iconbtn glass click-toggle-SAVED > ico-favorite fg-acc solid*SAVED loop-pulse*SAVED))) + (col gap-3 p-5 pb-32 > pill "Low light" + "Monstera deliciosa" f-disp t-3xl bold lh-tight trk-tight + (row gap-1 vmid > ico-star solid fg-acc t-sm + "4.9" semi t-sm + "(2.1k reviews)" t-sm fg-mute) + lip26 t-sm fg-mute lh-loose + @stats) + (mobdock pl-5 in-up > (col > "Price" t-2xs fg-mute up trk-wide + "$48" f-disp t-xl bold) + btn grow ml-4 click-inc-CART click-"Cart" click-delay-250 "Add to cart" > ico-shopping_bag t-base)'),
  screen("Cart","mobile",'screen sr-back > @navbar + (col px-5 > "Your cart ({CART})" f-disp t-3xl bold trk-tight pb-2 + (@listrow show*CART>=1) + (@listrow show*CART>=2) + (@listrow show*CART>=3) + (@empty show*CART==0) + (col gap-3 pt-4 show*CART>=1 > (row btw vmid > "Total" fg-mute + "$132" f-disp t-2xl bold) + btn click-show-SHEET "Checkout")) + scrim in-fade show*SHEET click-hide-SHEET + (sheet in-up show*SHEET > (row btw vmid > "Pay with card" f-disp t-xl bold + (iconbtn click-hide-SHEET > ico-close)) + lip14 t-sm fg-mute + btn click-hide-SHEET click-set-CART=0 click-show-TOAST "Pay $132") + (toast in-down show*TOAST > ico-check_circle solid fg-acc + "Order placed" med grow + "Close" semi fg-acc click-hide-TOAST)')];}
const S={screens:sampleScreens(),data:{NAME:"Sam",CART:2,TAB:1,SAVED:false,SHEET:false,TOAST:false,HIDEDOCK:false},
  sel:null,multi:new Set(),theme:"fern",dark:false,lofi:false,state:"idle",undo:[],redo:[],vp:{x:0,y:0,s:.6},play:null,hov:null,tab:"classes",lw:252,rw:304,style:{round:1,btn:"pill",card:20,field:12},assets:{},paths:{}};
const SAVEKEY="griddle-type-v2";
try{const raw=localStorage.getItem(SAVEKEY);if(raw){const o=JSON.parse(raw);if(o&&o.screens){S.screens=o.screens;S.data=o.data||S.data;S.theme=o.theme||S.theme;UID=Math.max(UID,o.uid||0)+1000;
  if(o.brand)for(const k in o.brand)if(THEMES[k])THEMES[k]=o.brand[k];if(o.style)S.style=o.style;if(o.user)Object.assign(USER,o.user);if(o.paths)S.paths=o.paths;if(o.assets)S.assets=o.assets;
  for(const t of Object.values(THEMES))Object.keys(t.light).forEach(r=>ROLE.add(r));}}}catch(_){}
S.sel=(S.screens[0].root.k.find(n=>n.t.includes("mobdock"))||S.screens[0].root).id;

function walk(fn){for(const sc of S.screens)(function w(n,p,i,d){fn(n,p,i,sc,d);n.k.forEach((c,j)=>w(c,n,j,d+1));})(sc.root,null,0,0);}
function find(id){let r=null;walk((n,p,i,sc,d)=>{if(!r&&n.id===id)r={n,p,i,sc,d};});return r;}
function findIn(screens,id){let r=null;for(const sc of screens)(function w(n){if(r)return;if(n.id===id){r=n;return;}n.k.forEach(w);})(sc.root);return r;}
function reid(n){n.id=nid();n.k.forEach(reid);return n;}
function pushUndo(prev){S.undo.push(prev||clone(S.screens));if(S.undo.length>80)S.undo.shift();S.redo=[];}
function screenBy(ref){if(!ref)return null;const q=ref.replace(/^"|"$/g,"");if(/^\d+$/.test(q))return S.screens[+q-1]||null;
  return S.screens.find(s=>s.name.toLowerCase()===q.toLowerCase()||slug(s.name)===slug(q))||null;}
function targets(){if(S.multi.size)return[...S.multi].map(find).filter(Boolean);const f=S.sel&&find(S.sel);return f?[f]:[];}

/* ── naming ── */
function nameOf(n){const t=n.t,q=t.find(x=>x[0]==='"'),pat=t.find(x=>PAT[x]&&x!=="screen"),lo=t.find(x=>/^li[ph]\d+$/.test(x)),ic=t.find(x=>/^ico-/.test(x)),im=t.find(x=>/^img/.test(x));
  const lay=t.find(x=>/^(row|col|g\d|stack|strip)$/.test(x));
  const main=pat||(!q&&!lo&&!ic&&!im?lay:"");const label=q?q.slice(1,-1):lo||(ic&&ic.slice(4))||im||"";
  return[main,label].filter(Boolean).join(" · ")||(t[0]==="screen"?"screen":t.slice(0,2).join(" "))||"box";}
function iconOf(n){const t=n.t;if(t.includes("screen"))return"smartphone";if(t.some(x=>x[0]==='"'))return"title";if(t.some(x=>/^li[ph]/.test(x)))return"notes";
  if(t.some(x=>/^img/.test(x))||t.includes("ava"))return"image";if(t.some(x=>/^ico-/.test(x)))return"interests";if(t.some(x=>/^click-/.test(x)))return"touch_app";if(t.some(x=>PAT[x]))return"widgets";
  if(t.some(x=>/^g\d$/.test(x)))return"grid_view";if(t.includes("row")||t.includes("strip"))return"view_column";return"check_box_outline_blank";}

/* ── render ── */
const LW="lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur".split(" ");
function hash(s){let h=7;for(const c of s)h=(h*31+c.charCodeAt(0))>>>0;return h;}
function lorem(seed,n,head){const s=hash(seed),w=[];for(let i=0;i<n;i++)w.push(LW[(s+i*7)%LW.length]);w[0]=w[0][0].toUpperCase()+w[0].slice(1);return w.join(" ")+(head?"":".");}
function textHTML(s,ctx){if(!ctx.lofi)return`<span class="tx">${esc(s)}</span>`;
  return`<span class="tx lo">${s.split(/\s+/).filter(Boolean).map(w=>`<i style="width:${Math.max(.6,w.length*.52).toFixed(2)}em"></i>`).join("")}</span>`;}
const decls=o=>Object.entries(o).map(([k,v])=>`${k}:${v}`).join(";");
function animOn(id){const p=S.play;return p&&performance.now()<p.until&&(!p.ids||p.ids.has(id));}
let VIEW={tgt:null,made:new Set(),match:new Set()};
const HIDDEN=new Set();
function nodeHTML(n,ctx,css,parentR,idx){
  const R=compile(n,ctx),id="n-"+n.id,base=Object.assign({},R.base);
  if(R.isOn)Object.assign(base,R.on);
  if(base.display==="none")HIDDEN.add(n.id);
  const names=[];if(R.anim&&animOn(n.id))names.push("gin-"+R.anim);
  if(R.loop)names.push("gl-"+R.loop);
  if(names.length){base["animation-name"]=names.join(",");if(R.loop){base["animation-iteration-count"]=names.length>1?"1,infinite":"infinite";base["animation-duration"]=names.length>1?"var(--dur,.55s),1.6s":(R.loop==="spin"?"1.2s":"1.6s");if(R.loop==="spin")base["animation-timing-function"]="linear";}}
  if(css){css.push(`#${id}{${decls(base)}}`);if(n.css)css.push(`#${id}{${n.css}}`);
    for(const[s,sel]of[["hov",":hover"],["prs",":active"],["foc",":focus-within"]])if(Object.keys(R[s]).length)css.push(`#${id}${sel},#${id}.pv-${s}{${decls(R[s])}}`);
    if(!R.isOn&&Object.keys(R.on).length)css.push(`#${id}.pv-on{${decls(R.on)}}`);
    if(R.grab)css.push(`#${id}::before{content:"";align-self:center;width:38px;height:5px;border-radius:9px;background:var(--c-line);margin:-6px 0 4px;flex:none}`);}
  let inner="";const c=R.content;
  if(c){if(c.k==="text")inner=textHTML(interp(c.text),ctx);else if(c.k==="lorem")inner=textHTML(lorem(n.id,c.n,c.h),ctx);
    else if(c.k==="ico")inner=ctx.lofi?`<i class="lico"></i>`:`<span class="ms${R.solid?" fill":""}">${esc(c.name)}</span>`;
    else if(c.k==="path")inner=`<svg class="pth${R.pdraw&&animOn(n.id)?" draw":""}" viewBox="${c.vb}" preserveAspectRatio="none"><path d="${esc(c.d)}" vector-effect="non-scaling-stroke"/></svg>`;else if(c.k==="img"){const u=R.src&&srcUrl(R.src);inner=ctx.lofi?`<svg class="phx" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1="0" y1="0" x2="100" y2="100"/><line x1="100" y1="0" x2="0" y2="100"/></svg>`:u?`<img class="phimg" src="${esc(u)}" alt="" draggable="false">`:`<i class="phi"></i>`;}}
  let cls="nd"+(R.ucls?R.ucls.map(c=>" u-"+c).join(""):"");if(c&&c.k==="img")cls+=" isimg";if(c&&c.k==="path")cls+=" ispath";
  if(ctx.run){if(R.click.length||Object.keys(R.swipe).length)cls+=" act";}
  else{if(n.id===S.sel){cls+=" is-sel";if(S.state!=="idle")cls+=" pv-"+S.state;}
    if(S.multi.has(n.id))cls+=" is-multi";if(VIEW.match.has(n.id))cls+=" is-match";
    if(n.id===VIEW.tgt&&n.id!==S.sel)cls+=" is-tgt";if(VIEW.made.has(n.id))cls+=" is-new";}
  const st=parentR&&parentR.stg?` style="--stg:${idx*70}ms"`:"";
  return`<div class="${cls}" id="${id}" data-id="${n.id}"${st}>${inner}${n.k.map((k,i)=>nodeHTML(k,ctx,css,R,i)).join("")}</div>`;}
function vars(ctx){const T=THEMES[S.theme],M=ctx.dark?"dark":"light",P=ctx.lofi?LOFI[M]:T[M];
  const s=Object.keys(T[M]).map(k=>"--c-"+k+":"+(P[k]||(ctx.lofi?(ctx.dark?"#5A5A62":"#B4B4BB"):T[M][k]))).join(";");
  const fd=fontOf(T,"disp"),fb=fontOf(T,"body"),fbt=fontOf(T,"btn");if(!ctx.lofi){ensureFont(fd);ensureFont(fb);ensureFont(fbt);}
  const g=n=>ctx.lofi?"'Geist'":"'"+n+"'",st=S.style,rb=st.btn==="pill"?"999px":st.btn==="square"?r1(3*st.round)+"px":r1(10*st.round)+"px";
  return s+";--f-disp:"+g(fd)+",'Geist',sans-serif;--f-body:"+g(fb)+",'Geist',sans-serif;--f-btn:"+g(fbt)+",'Geist',sans-serif;--r-btn:"+rb+";--r-card:"+st.card+"px;--r-field:"+st.field+"px";}
function chrome(sc){
  if(sc.dev==="mobile")return`<div class="sb"><span>9:41</span><i class="island"></i><span><span class="ms">signal_cellular_alt</span><span class="ms">wifi</span><span class="ms">battery_full</span></span></div><i class="hb"></i>`;
  if(sc.dev==="tablet")return`<div class="sb sb-t"><span>9:41  Tue 19 Nov</span><span><span class="ms">wifi</span><span class="ms">battery_full</span></span></div><i class="hb hb-t"></i>`;
  if(sc.dev==="canvas")return"";
  return`<div class="chrome"><i></i><i></i><i></i><span>fernway.shop</span></div>`;}
function devHTML(sc,css,run){const ctx={dark:S.dark,lofi:S.lofi,dev:sc.dev,w:sc.w,run};
  return`<div class="dev dev-${sc.dev}" style="width:${sc.w}px;height:${sc.h}px;${vars(ctx)}">${chrome(sc)}${nodeHTML(sc.root,ctx,css,null,0)}</div>`;}
const world=$("#world"),vp=$("#vp");
function render(){placeScreens();const css=[];let html="";const selScr=S.sel&&find(S.sel);HIDDEN.clear();
  S.screens.forEach((sc,si)=>{html+=`<figure class="scr${selScr&&selScr.sc===sc?" cur":""}" data-s="${si}" style="left:${sc.x}px;top:${sc.y}px"><figcaption data-root="${sc.root.id}" title="Drag to move · double-click to rename"><span class="ms capi">${devIco(sc.dev)}</span><span class="capn">${esc(sc.name)}</span> <span class="capm">${sc.w}×${sc.h} · ${bpOf(sc.w)}</span>${S.screens.length>1?`<button class="capx" data-delscr="${si}" title="Delete screen (:drop)" aria-label="Delete ${esc(sc.name)}"><span class="ms">delete</span></button>`:""}</figcaption>${devHTML(sc,css,false)}<i class="rz rz-r" data-rz="r" data-s="${si}" title="Drag to resize width"></i><i class="rz rz-b" data-rz="b" data-s="${si}" title="Drag to resize height"></i><i class="rz rz-c" data-rz="c" data-s="${si}" title="Drag to resize · double-click to reset"></i></figure>`;});
  const scroll={};world.querySelectorAll(".dev>.nd").forEach(r=>{scroll[r.dataset.id]=r.scrollTop;});
  world.innerHTML=html;worldSize();$("#gen").textContent=css.join("\n");
  world.querySelectorAll(".dev>.nd").forEach(r=>{if(scroll[r.dataset.id])r.scrollTop=scroll[r.dataset.id];});
  if(S.sel!==lastReveal){lastReveal=S.sel;reveal();}
  if(!$("#paneStyle").hidden&&!$("#styleBody").contains(document.activeElement))renderStyle();renderRaw();
  applyVP();renderLayers();renderSelBox();renderToolbar();renderData();if(!BAR.mode)idleBar();updateMode();if(PLAYER.open)redrawPlayer();}
let lastReveal=null;
function reveal(){const el=S.sel&&document.getElementById("n-"+S.sel);if(!el)return;const root=el.closest(".dev>.nd");if(!root||root===el)return;
  const er=el.getBoundingClientRect(),rr=root.getBoundingClientRect();if(!er.height)return;
  if(er.top<rr.top+50||er.bottom>rr.bottom-20)root.scrollTop+=(er.top-rr.top-90)/S.vp.s;}
function applyVP(){world.style.transform=`translate(${S.vp.x}px,${S.vp.y}px) scale(${S.vp.s})`;const g=24*S.vp.s;vp.style.backgroundSize=`${g}px ${g}px`;vp.style.backgroundPosition=`${S.vp.x}px ${S.vp.y}px`;$("#zoomv").textContent=Math.round(S.vp.s*100)+"%";placeTag();}
function placeTag(){const tag=$("#seltag"),el=S.sel&&document.getElementById("n-"+S.sel);if(!el||el.getClientRects().length===0){tag.hidden=true;return;}
  const r=el.getBoundingClientRect(),f=find(S.sel);if(!f){tag.hidden=true;return;}
  const rt=el.closest(".dev>.nd");if(rt&&rt!==el){const rr=rt.getBoundingClientRect();if(r.bottom<rr.top||r.top>rr.bottom){tag.hidden=true;return;}}tag.hidden=false;tag.textContent=nameOf(f.n)+(S.state!=="idle"?" · "+{hov:"hover",prs:"press",on:"on"}[S.state]:"");tag.style.left=Math.max(4,r.left)+"px";tag.style.top=Math.max(26,r.top)+"px";}
const panelW=()=>({l:innerWidth>1100?S.lw+24:12,r:innerWidth>820?S.rw+24:12});
function fit(){const W=innerWidth,H=innerHeight,{l,r}=panelW(),t=64,b=170;
  const ww=world.offsetWidth,wh=world.offsetHeight;const s=clamp(Math.min((W-l-r)/ww,(H-t-b)/wh),.15,1.2);
  S.vp={s,x:l+((W-l-r)-ww*s)/2,y:t+((H-t-b)-wh*s)/2};applyVP();}
function center(){const el=S.sel&&document.getElementById("n-"+S.sel);if(!el)return;const r=el.getBoundingClientRect(),{l,r:rr}=panelW();
  const cx=l+(innerWidth-l-rr)/2,cy=64+(innerHeight-64-170)/2;S.vp.x+=cx-(r.left+r.width/2);S.vp.y+=cy-(r.top+r.height/2);applyVP();}

/* ── layers ── */
const layersEl=$("#layers");
function renderLayers(){const path=new Set();
  if(S.sel)(function up(id){walk((n,p)=>{if(n.id===id){path.add(id);if(p)up(p.id);}});})(S.sel);
  let h="";for(const sc of S.screens){h+=`<div class="lrow scrrow${S.sel===sc.root.id?" on":""}" data-id="${sc.root.id}" style="--d:0"><span class="ms">${devIco(sc.dev)}</span><span class="ln">${esc(sc.name)}</span><span class="lm">${slug(sc.name)}</span>${S.screens.length>1?`<button class="ldel" data-delscr="${S.screens.indexOf(sc)}" title="Delete ${esc(sc.name)} (dd)" aria-label="Delete ${esc(sc.name)}"><span class="ms">delete</span></button>`:""}</div>`;
    (function w(n,d){for(const c of n.k){const hid=HIDDEN.has(c.id),cond=c.t.some(x=>/\*!?[A-Za-z_]/.test(x));
      h+=`<div class="lrow${S.sel===c.id?" on":""}${S.multi.has(c.id)?" multi":""}${hid?" dimmed":""}" data-id="${c.id}" style="--d:${d}"><span class="ms">${iconOf(c)}</span><span class="ln">${esc(nameOf(c))}</span>${cond?`<span class="ms eye" title="${hid?"Hidden by data right now":"Shown by data right now"}">${hid?"visibility_off":"rule"}</span>`:""}<span class="lm">${c.k.length||""}</span></div>`;
      if(c.k.length&&(d<2||path.has(c.id)))w(c,d+1);}})(sc.root,1);}
  layersEl.innerHTML=h;const on=layersEl.querySelector(".lrow.on");if(on)on.scrollIntoView({block:"nearest"});}
layersEl.addEventListener("click",e=>{const sr=e.target.closest(".lrow.scrrow");
  if(sr&&!e.target.closest("[data-delscr]")){const now=performance.now(),id=sr.dataset.id;
    if(lastLayer&&lastLayer.id===id&&now-lastLayer.t<420){lastLayer=null;const f=find(id);const row=layersEl.querySelector(`.lrow.scrrow[data-id="${id}"] .ln`);if(f&&row)renameScreen(f.sc,row);return;}lastLayer={id,t:now};}
  const x=e.target.closest("[data-delscr]");if(x){const sc=S.screens[+x.dataset.delscr];if(sc)dropScreen(sc);return;}const r=e.target.closest(".lrow");if(r)select(r.dataset.id);});

/* ── style: brand, colors, fonts, corners, images ── */
const GFONTS=["Inter","Geist","Roboto","Open Sans","Lato","Montserrat","Poppins","Raleway","Nunito","Work Sans","DM Sans","Manrope","Plus Jakarta Sans","Outfit","Figtree","Sora","Onest","Space Grotesk","Bricolage Grotesque","Syne","Unbounded","Lexend","Urbanist","Rubik","Karla","Archivo","Barlow","Instrument Sans","IBM Plex Sans","Fira Sans","Source Sans 3","Josefin Sans","Quicksand","Comfortaa","Fredoka","Baloo 2","Oswald","Bebas Neue","Anton","Archivo Black","Righteous","Fraunces","Playfair Display","DM Serif Display","Instrument Serif","Lora","Merriweather","EB Garamond","Cormorant Garamond","Libre Baskerville","Crimson Pro","Source Serif 4","IBM Plex Serif","Bitter","Abril Fatface","JetBrains Mono","IBM Plex Mono","Space Mono","Caveat","Kalam","Permanent Marker","Pacifico","Press Start 2P","Silkscreen"];
const loadedF=new Set(["Geist","Inter","Bricolage Grotesque","Fraunces","DM Sans","Space Grotesk","Syne","Manrope"]);
function addCSSLink(href){const l=document.createElement("link");l.rel="stylesheet";l.href=href;document.head.appendChild(l);}
const fam=n=>encodeURIComponent(n).replace(/%20/g,"+");
function ensureFont(name){name=String(name).replace(/['"]/g,"").trim();if(!name||loadedF.has(name))return;loadedF.add(name);
  addCSSLink(`https://fonts.googleapis.com/css2?family=${fam(name)}&display=swap`);addCSSLink(`https://fonts.googleapis.com/css2?family=${fam(name)}:wght@500;600;700;800&display=swap`);}
const previewed=new Set();
function previewFonts(){GFONTS.filter(f=>!loadedF.has(f)&&!previewed.has(f)).forEach(f=>{previewed.add(f);addCSSLink(`https://fonts.googleapis.com/css2?family=${fam(f)}&text=${encodeURIComponent(f)}&display=swap`);});}
const fontOf=(T,k)=>String(T[k]||T.body).replace(/'/g,"");
const r1=v=>Math.round(v*10)/10;
function radv(k){const R=S.style.round;if(k===undefined)return r1(8*R)+"px";if(k==="full")return"999px";if(k==="btn"||k==="card"||k==="field")return`var(--r-${k})`;
  const N={none:0,sm:4,md:8,lg:12,xl:16,"2xl":20,"3xl":28}[k];if(N!==undefined)return r1(N*R)+"px";return SP(k);}
function srcOk(s){if(s[0]==='"')return s.length>2;return!!S.assets[s];}
function srcUrl(s){if(s[0]==='"')return s.replace(/^"|"$/g,"");return S.assets[s]||"";}
const ROLES=[["sur","Surface"],["card","Card"],["ink","Ink"],["mute","Muted"],["line","Line"],["pri","Primary"],["onpri","On primary"],["acc","Accent"],["onacc","On accent"]];
const BASE_ROLES=new Set(ROLES.map(r=>r[0]));
let openFont=null;
function refreshVars(){world.querySelectorAll(".scr").forEach(f=>{const sc=S.screens[+f.dataset.s],d=f.querySelector(".dev");if(sc&&d)d.style.cssText=`width:${sc.w}px;height:${sc.h}px;${vars({dark:S.dark,lofi:S.lofi,dev:sc.dev})}`;});
  const pv=$("#cprev");if(pv)pv.style.cssText=vars({dark:S.dark,lofi:false,dev:"mobile"});if(PLAYER.open)redrawPlayer();}
function renderStyle(){const el=$("#styleBody");if(!el||$("#paneStyle").hidden)return;const T=THEMES[S.theme];
  const sel=S.sel&&find(S.sel),roles=Object.keys(T.light).map(r=>[r,(ROLES.find(x=>x[0]===r)||[r,r])[1]]);
  el.innerHTML=`
  <section class="ssec"><h4>Brand</h4><div class="presets">${Object.entries(THEMES).map(([k,t])=>`<button class="preset" data-preset="${k}" aria-pressed="${k===S.theme}"><i style="--a:${t[t.mode||"light"].pri};--b:${t[t.mode||"light"].acc};--c:${t[t.mode||"light"].sur}"></i><span style="font-family:'${fontOf(t,"disp")}',var(--font)">${esc(t.name)}</span>${t.mode?`<small class="pmode ms" title="Opens in ${t.mode}">${t.mode==="dark"?"dark_mode":"light_mode"}</small>`:""}</button>`).join("")}</div></section>
  <section class="ssec"><h4>Colors <small>light · dark</small></h4>${roles.map(([r,l])=>`<div class="prow"><label class="sw" style="--c:${T.light[r]}"><input type="color" data-m="light" data-r="${r}" value="${T.light[r]}" aria-label="${esc(l)}, light"></label><label class="sw" style="--c:${T.dark[r]}"><input type="color" data-m="dark" data-r="${r}" value="${T.dark[r]}" aria-label="${esc(l)}, dark"></label><span class="rn">${esc(l)} <code>${r}</code></span>${BASE_ROLES.has(r)?"":`<button class="ib sm" data-delrole="${r}" title="Remove ${r}"><span class="ms">close</span></button>`}</div>`).join("")}
    <div class="addrow"><input id="newRole" placeholder="New color name, like leaf" maxlength="12" autocomplete="off" spellcheck="false" aria-label="New color name"><label class="sw" style="--c:#7C5CFF"><input type="color" id="newRoleC" value="#7C5CFF" aria-label="New color"></label><button class="mini" id="addRole">Add</button></div>
    <p class="hint">Every color works as <code>bg-name</code>, <code>fg-name</code> and <code>b-name</code>.</p></section>
  <section class="ssec"><h4>Fonts <small>Google Fonts</small></h4>${[["disp","Headings","f-disp · lih"],["body","Paragraphs","f-body · lip"],["btn","Buttons","f-btn · btn, chip"]].map(([k,l,h])=>`<div class="frow"><span>${l}<small>${h}</small></span><button class="fbtn" data-font="${k}" aria-expanded="${openFont===k}" style="font-family:'${fontOf(T,k)}',var(--font)">${esc(fontOf(T,k))}<span class="ms">unfold_more</span></button></div>${openFont===k?`<div class="fpick"><input id="fq" placeholder="Search, or type any Google Font" autocomplete="off" spellcheck="false" aria-label="Search fonts"><div class="flist" id="flist">${fontList("")}</div></div>`:""}`).join("")}</section>
  <section class="ssec"><h4>Corners</h4>
    <div class="srow"><span>Roundness</span><input type="range" min="0" max="2" step=".25" data-sty="round" value="${S.style.round}" aria-label="Roundness"><output>${S.style.round}×</output></div>
    <div class="srow"><span>Buttons</span><div class="seg">${["square","rounded","pill"].map(b=>`<button data-btnshape="${b}" aria-pressed="${S.style.btn===b}">${b[0].toUpperCase()+b.slice(1)}</button>`).join("")}</div></div>
    <div class="srow"><span>Cards</span><input type="range" min="0" max="36" step="1" data-sty="card" value="${S.style.card}" aria-label="Card corners"><output>${S.style.card}px</output></div>
    <div class="srow"><span>Inputs</span><input type="range" min="0" max="28" step="1" data-sty="field" value="${S.style.field}" aria-label="Input corners"><output>${S.style.field}px</output></div>
    <div class="cprev" id="cprev" style="${vars({dark:S.dark,lofi:false,dev:"mobile"})}"><div class="pv-card"><span class="pv-h">${esc(fontOf(T,"disp"))}</span><span class="pv-p">Paragraph text in ${esc(fontOf(T,"body"))}</span><span class="pv-field"><span class="ms">search</span>Search</span><span class="pv-btn">Button</span></div></div></section>
  <section class="ssec"><h4>Images <small>${Object.keys(S.assets).length}</small></h4>
    <div class="drop" id="imgDrop"><span class="ms">add_photo_alternate</span><span>Drop images here or straight onto any element</span><button class="mini" id="imgPick">Upload</button></div>
    ${Object.keys(S.assets).length?`<div class="igrid">${Object.entries(S.assets).map(([k,u])=>`<div class="ithumb"><button data-useimg="${k}" title="Put on the selected element"><img src="${u}" alt="${esc(k)}"></button><code>src-${esc(k)}</code><button class="ib sm" data-delimg="${k}" title="Remove ${esc(k)}"><span class="ms">close</span></button></div>`).join("")}</div>`:""}
    <p class="hint">${sel?`Click an image to put it on <b>${esc(nameOf(sel.n))}</b>, or type <code>src-name</code>.`:"Select an element, then click an image to use it."} Web images work too: <code>src-"https://…"</code></p></section>${twPalette()}${pathsSection()}`;
  if(openFont){const q=$("#fq");if(q)q.focus();previewFonts();}}
function fontList(q){q=q.toLowerCase();const cur=fontOf(THEMES[S.theme],openFont);const l=GFONTS.filter(f=>f.toLowerCase().includes(q));
  return l.map(f=>`<button data-pickfont="${esc(f)}" aria-pressed="${f===cur}" style="font-family:'${f}',var(--font)">${esc(f)}</button>`).join("")+(q&&!l.some(f=>f.toLowerCase()===q)?`<p class="hint">Press Enter to load “${esc(q)}” from Google Fonts.</p>`:"");}
function pickFont(name){const nm=name.trim().replace(/\b\w/g,c=>c.toUpperCase());if(!nm)return;THEMES[S.theme][openFont]=nm;ensureFont(nm);log(`${{disp:"headings",body:"paragraphs",btn:"buttons"}[openFont]} → ${nm}`,"ok");openFont=null;render();renderStyle();}
function applyImage(ids,name){if(!ids.length){toast("Select an element first");return;}pushUndo();
  for(const id of ids){const f=find(id);if(!f)continue;f.n.t=f.n.t.filter(t=>!/^src-/.test(t));f.n.t.push("src-"+name);}log(`src-${name} on ${ids.length} element${ids.length>1?"s":""}`,"ok");render();}
function uniqueName(base){let n=slug(base).replace(/-/g,"")||"image",k=n,i=2;while(S.assets[k])k=n+(i++);return k;}
function readImage(file){return new Promise(res=>{const fr=new FileReader();fr.onload=()=>{const url=fr.result;
    if(file.type==="image/svg+xml"||file.type==="image/gif"){res(url);return;}
    const im=new Image();im.onload=()=>{const m=1400,k=Math.min(1,m/Math.max(im.width,im.height));const c=document.createElement("canvas");c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);
      c.getContext("2d").drawImage(im,0,0,c.width,c.height);try{res(c.toDataURL(file.type==="image/png"?"image/png":"image/jpeg",.86));}catch(_){res(url);}};im.onerror=()=>res(url);im.src=url;};
    fr.onerror=()=>res(null);fr.readAsDataURL(file);});}
async function addFiles(files,targetId){const imgs=[...files].filter(f=>/^image\//.test(f.type));if(!imgs.length){toast("Drop an image file");return;}let last=null;
  for(const f of imgs){const url=await readImage(f);if(!url)continue;const k=uniqueName(f.name.replace(/\.[^.]+$/,""));S.assets[k]=url;last=k;log(`added image src-${k}`,"ok");}
  if(last&&targetId)applyImage([targetId],last);else render();renderStyle();}
const sb=$("#styleBody");
sb.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;const d=b.dataset;
  if(d.preset){useTheme(d.preset);openFont=null;render();renderStyle();return;}
  if(d.delrole){const r=d.delrole;for(const t of Object.values(THEMES)){delete t.light[r];delete t.dark[r];}ROLE.delete(r);log(`removed color ${r}`);render();renderStyle();return;}
  if(b.id==="addRole"){const nm=$("#newRole").value.trim().toLowerCase(),c=$("#newRoleC").value.toUpperCase();
    if(!/^[a-z]{2,12}$/.test(nm)){toast("Use 2–12 lowercase letters");return;}if(ROLE.has(nm)){toast(`${nm} already exists`);return;}
    for(const t of Object.values(THEMES)){t.light[nm]=c;t.dark[nm]=c;}ROLE.add(nm);log(`new color ${nm} · try bg-${nm}`,"ok");render();renderStyle();return;}
  if(d.font){openFont=openFont===d.font?null:d.font;renderStyle();return;}
  if(d.pickfont){pickFont(d.pickfont);return;}
  if(d.btnshape){S.style.btn=d.btnshape;render();renderStyle();return;}
  if(b.id==="imgPick"){$("#imgFile").click();return;}
  if(d.useimg){applyImage(S.multi.size?[...S.multi]:S.sel?[S.sel]:[],d.useimg);renderStyle();return;}
  if(d.delimg){delete S.assets[d.delimg];log(`removed image ${d.delimg}`);render();renderStyle();return;}});
sb.addEventListener("input",e=>{const t=e.target;
  if(t.dataset.r){THEMES[S.theme][t.dataset.m][t.dataset.r]=t.value.toUpperCase();t.parentNode.style.setProperty("--c",t.value);refreshVars();return;}
  if(t.id==="newRoleC"){t.parentNode.style.setProperty("--c",t.value);return;}
  if(t.id==="fq"){$("#flist").innerHTML=fontList(t.value);return;}
  if(t.dataset.sty){S.style[t.dataset.sty]=+t.value;t.nextElementSibling.textContent=t.dataset.sty==="round"?t.value+"×":t.value+"px";if(t.dataset.sty==="round")render();else refreshVars();}});
sb.addEventListener("keydown",e=>{if(e.target.id==="fq"){if(e.key==="Enter"){const v=e.target.value.trim(),lv=v.toLowerCase(),exact=GFONTS.find(f=>f.toLowerCase()===lv),some=GFONTS.filter(f=>f.toLowerCase().includes(lv));pickFont(exact||(some.length===1?some[0]:v));}
  else if(e.key==="Escape"){openFont=null;renderStyle();}}
  if(e.target.id==="newRole"&&e.key==="Enter")$("#addRole").click();});
sb.addEventListener("dragover",e=>{if(e.target.closest("#imgDrop")){e.preventDefault();e.target.closest("#imgDrop").classList.add("over");}});
sb.addEventListener("dragleave",e=>{const z=e.target.closest("#imgDrop");if(z)z.classList.remove("over");});
sb.addEventListener("drop",e=>{if(!e.target.closest("#imgDrop"))return;e.preventDefault();addFiles(e.dataTransfer.files,null);});
$("#imgFile").addEventListener("change",e=>{addFiles(e.target.files,null);e.target.value="";});

/* ── resizable columns ── */
document.querySelectorAll(".rsz").forEach(h=>h.addEventListener("pointerdown",e=>{e.preventDefault();h.setPointerCapture(e.pointerId);h.classList.add("on");
  const k=h.dataset.rsz,sx=e.clientX,w0=S[k];
  const mv=ev=>{S[k]=clamp(w0+(k==="lw"?1:-1)*(ev.clientX-sx),200,520);document.documentElement.style.setProperty("--"+k,S[k]+"px");placeTag();};
  const up=()=>{h.classList.remove("on");h.removeEventListener("pointermove",mv);h.removeEventListener("pointerup",up);};
  h.addEventListener("pointermove",mv);h.addEventListener("pointerup",up);}));

/* ── classes panel ── */
const VOCAB=[
 ["Kits",[["@navbar","Top bar with menu, title and bag"],["@dock","Floating mobile dock with four tabs"],["@search","Search field with icons"],["@chips","Scrolling row of filter chips"],["@card","Product card: image, title, price, button"],["@listrow","Avatar, two lines and a chevron"],["@hero","Big headline, copy and two buttons"],["@sheet","Bottom sheet with a handle"],["@toast","Little message that drops in from the top"],["@fab","Floating action button"],["@login","Email, password and sign in"],["@stats","Three numbers in cards"],["@empty","Friendly empty state"]]],
 ["Interaction",[['click-"Cart"',"Tap goes to a screen"],["click-back","Tap goes back"],["click-delay-200","Wait 200ms before the tap acts"],['sl-"Product"',"Swipe left goes to a screen"],["sr-back","Swipe right goes back"],['su-"Cart"',"Swipe up goes to a screen"],["sl-2","Swipe sensitivity, 1 stiff to 5 light"],["click-toggle-SAVED","Tap flips a true/false"],["click-inc-CART","Tap adds 1"],["click-dec-CART","Tap takes 1 away"],["click-set-TAB=2","Tap sets a value"],["click-show-SHEET","Tap sets it true"],["click-hide-SHEET","Tap sets it false"],["click-play","Tap replays this screen's motion"],["tr-fade","Fade to the next screen"],["tr-up","Next screen slides up"],["tr-none","Cut with no transition"]]],
 ["Data & logic",[["hidden","Always hidden"],["hidden*SHOWDOCK","Hidden while SHOWDOCK is true"],["hidden*!HIDEDOCK","Hidden while HIDEDOCK is false"],["show*SCORE>=20","Only shown when SCORE is 20 or more"],["on*TAB==2","On state when TAB is 2"],["solid*SAVED","Any class can take a condition"],['"Hi {NAME}"',"Put a value in text"]]],
 ["Patterns",[["mobdock","Floats at the bottom, over the content"],["topbar","Sticks to the top, blurred"],["btn","Filled pill button"],["ghost","Outlined button"],["chip","Small filter pill; add on to select"],["pill","Tiny label tag"],["cardy","Raised card"],["glass","Frosted see-through surface"],["sheet","Bottom sheet"],["scrim","Dark veil over the screen"],["toast","Message bar at the top"],["fab","Round floating button"],["field","Input look"],["ava","Round avatar image"],["iconbtn","Round icon button"],["tab","Dock tab; add on for the current one"],["stack","Column with a gap"],["strip","Row that scrolls sideways"],["hero","Roomy column for a big intro"],["hr","Divider line"]]],
 ["Content",[['"Hello"',"Your own text"],["lip7","Lorem ipsum, 7 words"],["lip24","Lorem paragraph, 24 words"],["lih3","Lorem headline, 3 words"],["img","Image placeholder, 4:3"],["img-16:9","Image in any ratio"],["img-1:1","Square image"],["src-photo","Your uploaded image (Style › Images)"],['src-"https://…"',"Image from the web"],["ico-favorite","Material icon by name"],["solid","Filled icon"]]],
 ["Layout",[["row","Children side by side"],["col","Children stacked"],["mid","Center both ways"],["vmid","Center vertically in a row"],["btw","Push children apart"],["grow","Take the leftover space"],["nosh","Never shrink"],["wrap","Wrap onto new lines"],["g2","Two-column grid"],["g3","Three-column grid"],["abs","Take out of the flow"],["rel","Anchor for abs children"],["stick","Stick to the top"],["inset","Cover the parent"],["pin-b","Pin to the bottom"],["pin-x","Stretch left to right"],["pin-tr","Pin to the top right"],["clip","Hide overflow"],["scroll-x","Scroll sideways"],["self-c","Center just this one"]]],
 ["Spacing & size",[["p-4","Padding 16px (4px steps)"],["px-5","Padding left and right"],["py-3","Padding top and bottom"],["m-2","Margin 8px"],["mt-auto","Push to the bottom"],["gap-3","Space between children"],["w-full","Full width"],["w-1/2","Half width"],["h-40","Height 160px"],["sz-10","Width and height 40px"],["r-xl","Round corners 16px"],["r-full","Fully round"],["rt-3xl","Round the top corners"],["b","1px border"],["bb","Bottom border only"],["b-2","2px border"],["r-btn","Brand button corners"],["r-card","Brand card corners"],["r-field","Brand input corners"]]],
 ["Type",[["t-sm","14px"],["t-xl","20px"],["t-3xl","30px"],["semi","Weight 600"],["bold","Weight 700"],["f-disp","Brand display font"],["f-btn","Brand button font"],["f-mono","Monospace"],["f-[Space_Grotesk]","Any Google Font"],["up","Uppercase"],["trk-wide","Letter spacing"],["lh-tight","Tight lines"],["t-c","Center text"],["clamp2","Cut after two lines"],["trunc","One line with …"]]],
 ["Color & surface",[["bg-pri","Primary brand color"],["bg-acc","Accent color"],["bg-card","Card surface"],["bg-sur","Page surface"],["fg-mute","Quiet text"],["fg-onpri","Text on primary"],["bg-pri/10","Any color at 10%"],["bg-grad","Primary to accent gradient"],["b-line","Border in the line color"],["sh","Soft shadow"],["sh-xl","Deep shadow"],["op-60","60% opacity"],["blur-bg","Blur what's behind"]]],
 ["Motion",[["in-up","Rise in when it appears"],["in-fade","Fade in"],["in-pop","Pop in"],["in-left","Slide in from the left"],["stg","Stagger the children's entrances"],["dl-200","Wait 200ms"],["dur-800","Take 800ms"],["loop-float","Float forever"],["loop-pulse","Pulse forever"],["loop-spin","Spin forever"],["lift","Raise with a shadow"],["shrink","Press down"]]],
 ["States & variants",[["hov:lift","When hovered"],["prs:shrink","When pressed"],["on","Turn the on state on"],["on:bg-pri","When on (selected, current)"],["foc:b-pri","When focused"],["dark:bg-card","Only in dark brand"],["lo:hide","Only in lo-fi"],["hi:sh-lg","Only in hi-fi"],["mob:px-5","Only on mobile screens"],["desk:g3","Only on desktop screens"]]]];
const CMDS=[[":sel ","Select every element with all these classes"],[":sel chip | add r-md","Select, then pipe a command"],[":add ","Add classes to the selection"],[":rm ","Remove classes from the selection"],[":set CART=3","Set a data value"],[":toggle SHEET","Flip a true/false"],[":inc CART","Add 1"],[":data","List data values"],[":run","Run the prototype"],[":go Cart","Jump to a screen"],[":lo","Lo-fi"],[":hi","Hi-fi"],[":dark","Dark brand colors"],[":light","Light brand colors"],[":theme fern","Brand: Fern"],[":theme ember","Brand: Ember"],[":theme tide","Brand: Tide"],[":theme grape","Brand: Grape"],[":theme plain","Plain: standard light"],[":theme midnight","Midnight: standard dark"],[":theme mono","Brand: Mono"],[":theme paper","Brand: Paper"],[":theme neon","Brand: Neon, dark"],[":theme ocean","Brand: Ocean"],[":theme rose","Brand: Rose"],[":theme dusk","Brand: Dusk, dark"],[":play","Replay motion"],[":wrap row gap-3","Wrap selection in a new box"],[":dup","Duplicate"],[":del","Delete"],[":undo","Undo"],[":redo","Redo"],[":new mobile","New mobile screen"],[":new desktop","New desktop screen"],[":state hov","Preview hover"],[":fit","Fit screens"],[":w","Save in this browser"],[":e!","Throw away changes and reload the sample"],[":reg","List recorded macros"],[":help","How the keys work"]];
VOCAB.find(g=>g[0]==="Kits")[1].push(["@tabs","Segmented tabs"],["@switch","Toggle switch wired to ON"],["@settings","Settings rows with working switches"],["@profile","Avatar, name, stats and buttons"],["@post","Social post with image and actions"],["@chat","Chat bubbles and a message field"],["@form","Sign-up form with labels"],["@modal","Dialog over a dark veil"],["@onboard","Onboarding slide with page dots"],["@media","Music player card"],["@steps","Three-step progress"],["@banner","Gradient promo banner"],["@gallery","Grid of six images"],["@table","Table with header and rows"],["@pricing","Three pricing tiers"],["@sidebar","Desktop side navigation"],["@kanban","Three columns of cards"],["@footer","Desktop footer links"],["@skel","Wireframe skeleton block"]);
VOCAB.splice(1,0,["Canvas",[["@canvas","Design board: notes, palette, type, components"],["@flow","User flow: screens joined by lines"],["board","Free canvas; children place with at-"],["at-40,80","Place at x 40, y 80 (drag it on the canvas)"],["note","Sticky note"],["frame","Labelled card that floats"],["sw","Color swatch; add bg-pri"],["dots","Dotted grid background"],["wire","Dashed wireframe outline"],["rot--3","Tilt 3° left"],["rot-2","Tilt 2° right"],["z-10","Bring forward"]]]);
VOCAB.find(g=>g[0]==="Patterns")[1].push(["bubble","Chat bubble from them"],["me","Chat bubble from you"]);
VOCAB.splice(VOCAB.findIndex(g=>g[0]==="Color & surface")+1,0,["Tailwind colors",[...Object.keys(TWC).map(k=>["bg-"+k+"-500",k[0].toUpperCase()+k.slice(1)+", shades 50 to 950"]),["text-slate-600","Text color (fg- works too)"],["border-zinc-200","Border color (b- works too)"],["bg-sky-500/20","Any shade at 20%"],["hov:bg-indigo-600","On hover"],["bg-white","White"],["bg-black","Black"],["bg-transparent","See-through"],["fg-current","Same as the text color"]]]);
VOCAB.find(g=>g[0]==="States & variants")[1].push(["sm:g2","From 640px wide"],["md:row","From 768px wide"],["lg:px-16","From 1024px wide"],["xl:g4","From 1280px wide"],["2xl:maxw-[1200px]","From 1536px wide"],["tab:px-8","Only on tablet screens"]);
VOCAB.find(g=>g[0]==="Layout")[1].push(["g1","One-column grid"],["g4","Four-column grid"],["md:hide","Hide from 768px up"],["hide md:row","Show only from 768px up"]);
VOCAB.find(g=>g[0]==="Kits")[1].unshift(["@nav","Responsive top nav: links from md"],["@section","Text and image, side by side from md"],["@features","1, 2 or 3 columns by width"],["@cards","Product cards, 1 to 3 columns"]);
CMDS.push([":def hero-card col gap-4 p-6","Make your own class"],[":def @promo banner + @cards","Make your own kit"],[":mk hero-card","Turn the selection's classes into one class (gm)"],[":kit promo","Save the selection as a kit (gK)"],[":undef hero-card","Remove one of yours"],[":draw squiggle","Draw a stroke and keep it as path-squiggle (gd)"],[":path wave2 M0 50 C 30 0, 70 100, 100 50","Type an SVG path"],[":unpath squiggle","Remove one of your paths"],[":new tablet","New tablet screen"],[":new canvas","New design canvas"],[":new phone Checkout","New phone screen with a name"],[":size 390x844","Resize this screen"],[":size tablet","Resize to a device"],[":size h+400","Make it taller"],[":name Home","Rename this screen"],[":drop","Delete this screen"]);
const FLAT=[];VOCAB.forEach(([g,list])=>list.forEach(([k,d])=>FLAT.push({k,d,g})));
const expand=k=>k[0]==="@"?KITS[k.slice(1)]:PAT[k]?PAT[k].join(" "):"";
const GICO={Kits:"widgets",Canvas:"draw",Interaction:"touch_app","Data & logic":"database",Patterns:"style",Content:"text_fields",Layout:"view_quilt","Spacing & size":"straighten",Type:"title","Color & surface":"palette",Motion:"animation","States & variants":"toggle_on","Tailwind colors":"format_color_fill",Yours:"person",Paths:"gesture"};
const CV={view:"grid",group:"type",only:"",shut:{}};
try{Object.assign(CV,JSON.parse(localStorage.getItem("griddle-cheat")||"{}"));}catch(_){}
const saveCV=()=>{try{localStorage.setItem("griddle-cheat",JSON.stringify(CV));}catch(_){}};
$("#cq").closest("label").insertAdjacentHTML("afterend",`<div class="cbar"><div class="seg" role="group" aria-label="View"><button data-cv="grid" title="Grid"><span class="ms">grid_view</span>Grid</button><button data-cv="list" title="List"><span class="ms">view_agenda</span>List</button></div><div class="seg" role="group" aria-label="Order"><button data-cg="type" title="Group by type">Groups</button><button data-cg="az" title="One list, A to Z">A–Z</button></div></div><div class="ctypes" id="cTypes"></div>`);
const sortKey=k=>k.replace(/^[@"']/,"").toLowerCase();
function cheatItem(k,d,g){const x=expand(k),cat=catOf(k),tw=twColor(k.replace(/^[a-z0-9]+:/,""),false),sw=tw&&tw.c[0]==="#"?`<i class="tsw" style="background:${tw.c}"></i>`:"";const tip=d+(x?" — "+x:"");
  if(CV.view==="grid")return`<button class="ci tile" data-k="${esc(k)}" title="${esc(tip)}" style="--kc:var(--k-${cat})"><code class="k-${cat}">${sw}${esc(k)}</code><span>${esc(d)}</span>${CV.group==="az"?`<small>${esc(g)}</small>`:""}</button>`;
  return`<button class="ci" data-k="${esc(k)}" title="${esc(tip)}"><code class="k-${cat}">${sw}${esc(k)}</code><span>${esc(d)}${CV.group==="az"?` <small class="cg">${esc(g)}</small>`:""}</span>${x?`<em>${esc(x)}</em>`:""}</button>`;}
function renderCheat(){const q=$("#cq").value.trim().toLowerCase();
  document.querySelectorAll("[data-cv]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.cv===CV.view));
  document.querySelectorAll("[data-cg]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.cg===CV.group));
  const hit=([k,d])=>!q||k.toLowerCase().includes(q)||d.toLowerCase().includes(q)||expand(k).includes(q);
  const groups=VOCAB.map(([g,list])=>[g,list.filter(hit)]);
  $("#cTypes").innerHTML=`<button data-only="" aria-pressed="${!CV.only}">All</button>`+groups.map(([g,l])=>`<button data-only="${esc(g)}" aria-pressed="${CV.only===g}"${l.length?"":" disabled"}><span class="ms">${GICO[g]||"label"}</span>${esc(g)}<small>${l.length}</small></button>`).join("");
  const shown=groups.filter(([g,l])=>l.length&&(!CV.only||CV.only===g));
  const wrap=h=>CV.view==="grid"?`<div class="cgrid">${h}</div>`:h;
  let html;
  if(CV.group==="az"){const all=[];shown.forEach(([g,l])=>l.forEach(([k,d])=>all.push([k,d,g])));all.sort((a,b)=>sortKey(a[0]).localeCompare(sortKey(b[0])));
    html=all.length?`<div class="cgrp">${wrap(all.map(([k,d,g])=>cheatItem(k,d,g)).join(""))}</div>`:"";}
  else html=shown.map(([g,l])=>{const shut=!q&&CV.shut[g];
    return`<div class="cgrp${shut?" shut":""}"><h4 data-shut="${esc(g)}"><span class="ms">${GICO[g]||"label"}</span>${esc(g)}<small>${l.length}${g==="Kits"?" · adds inside":g==="Canvas"?" · drag to move":""}</small><span class="ms chev">expand_more</span></h4>${shut?"":wrap(l.map(([k,d])=>cheatItem(k,d,g)).join(""))}</div>`;}).join("");
  $("#cheat").className="cscroll cv-"+CV.view;
  $("#cheat").innerHTML=html||`<p style="padding:12px;color:var(--text-3)">No classes match “${esc(q)}”.</p>`;}
document.querySelector(".cbar").addEventListener("click",e=>{const v=e.target.closest("[data-cv]"),g=e.target.closest("[data-cg]");if(v)CV.view=v.dataset.cv;if(g)CV.group=g.dataset.cg;if(v||g){saveCV();renderCheat();}});
$("#cTypes").addEventListener("click",e=>{const b=e.target.closest("[data-only]");if(!b)return;CV.only=CV.only===b.dataset.only?"":b.dataset.only;saveCV();renderCheat();$("#cheat").scrollTop=0;});
$("#cheat").addEventListener("click",e=>{const h=e.target.closest("[data-shut]");if(!h)return;const g=h.dataset.shut;CV.shut[g]=!CV.shut[g];saveCV();renderCheat();});
$("#cq").addEventListener("input",renderCheat);
$("#cq").addEventListener("keydown",e=>{if(e.key==="Escape")$("#cq").blur();});
$("#cheat").addEventListener("pointerdown",e=>{if(e.target.closest(".ci"))e.preventDefault();});
$("#cheat").addEventListener("click",e=>{const b=e.target.closest(".ci");if(!b)return;insertToken(b.dataset.k);});
function renderSelBox(){const f=S.sel&&find(S.sel);const box=$("#selbox");
  if(S.multi.size>1){box.innerHTML=`<div class="selname"><span class="ms">select_all</span>${S.multi.size} selected<small>i adds · !cls removes</small></div><div style="color:var(--text-3);font-size:12px">Every command now applies to all of them. Esc clears.</div>`;return;}
  if(!f){box.innerHTML=`<div class="selname"><span class="ms">ads_click</span>Nothing selected</div><div style="color:var(--text-3);font-size:12px">Click an element, or press j.</div>`;return;}
  const shown=BAR.mode==="edit"&&BAR.target===S.sel?lex(bIn.value).filter(t=>!/^[>+^()]/.test(t)):f.n.t;
  box.innerHTML=`<div class="selname"><span class="ms">${iconOf(f.n)}</span>${esc(nameOf(f.n))}<small>${f.n.k.length} inside</small></div><div class="chips">${shown.map((t,i)=>`<span class="tchip"><span class="k-${valid(t)?catOf(t):"bad"}">${esc(t)}</span><button data-rm="${i}" title="Remove ${esc(t)}" aria-label="Remove ${esc(t)}"><span class="ms">close</span></button></span>`).join("")||`<span style="color:var(--text-3);font-size:12px">No classes yet</span>`}</div>`;}
$("#selbox").addEventListener("pointerdown",e=>{if(e.target.closest("[data-rm]"))e.preventDefault();});
$("#selbox").addEventListener("click",e=>{const b=e.target.closest("[data-rm]");if(!b)return;const f=find(S.sel);if(!f)return;
  if(BAR.mode==="edit"){const t=lex(bIn.value);t.splice(+b.dataset.rm,1);bIn.value=t.join(" ")+" ";barInput();return;}
  pushUndo();f.n.t.splice(+b.dataset.rm,1);render();});
document.querySelector(".ptabs").addEventListener("click",e=>{const b=e.target.closest("[data-tab]");if(!b)return;S.tab=b.dataset.tab;document.querySelectorAll("[data-tab]").forEach(x=>x.setAttribute("aria-pressed",x===b));
  for(const[t,p]of[["classes","#paneClasses"],["style","#paneStyle"],["data","#paneData"],["raw","#paneRaw"]])$(p).hidden=S.tab!==t;if(S.tab==="style")renderStyle();if(S.tab==="raw")renderRaw();});

/* ── data panel ── */
function renderData(){const el=$("#dataList");const ae=document.activeElement;if(!el||(ae&&ae.tagName==="INPUT"&&el.contains(ae)))return;
  el.innerHTML=Object.entries(S.data).map(([k,v])=>{const t=typeof v;
    const ctl=t==="boolean"?`<button class="tog" data-dk="${k}" aria-pressed="${v}" aria-label="${k}"></button>`:`<input type="${t==="number"?"number":"text"}" data-dk="${k}" value="${esc(v)}" aria-label="${k}">`;
    return`<div class="drow"><div><code>${esc(k)}</code><small>${t==="boolean"?"true / false":t}</small></div>${ctl}<button class="ib" data-ddel="${k}" title="Remove ${k}" style="width:26px;height:26px"><span class="ms" style="font-size:16px">close</span></button></div>`;}).join("");}
function setData(k,v,quiet){S.data[k]=v;if(!quiet)log(`${k} = ${JSON.stringify(v)}`,"ok");render();}
$("#dataList").addEventListener("click",e=>{const t=e.target.closest(".tog");if(t){setData(t.dataset.dk,!S.data[t.dataset.dk]);return;}
  const d=e.target.closest("[data-ddel]");if(d){delete S.data[d.dataset.ddel];log(`removed ${d.dataset.ddel}`);render();}});
$("#dataList").addEventListener("change",e=>{const t=e.target;if(!t.dataset.dk)return;t.blur();setData(t.dataset.dk,t.type==="number"?+t.value:t.value);});
$("#dNew").addEventListener("keydown",e=>{if(e.key!=="Enter")return;const m=e.target.value.match(/^\s*([A-Za-z_]\w*)\s*=?\s*(.*)$/);if(!m){toast("Write it like CART = 2");return;}
  e.target.value="";setData(m[1],m[2]===""?false:parseVal(m[2]));});

/* ── console ── */
const bIn=$("#bIn"),bHl=$("#bHl"),pop=$("#pop");
const BAR={mode:null,target:null,snap:null,made:[],motion:"",cancel:false};
const LOG=[];
function log(t,kind){LOG.push({t,kind});if(LOG.length>120)LOG.shift();const el=$("#clog");el.innerHTML=LOG.slice(-40).map(x=>`<div class="${x.kind||""}">${esc(x.t)}</div>`).join("");el.scrollTop=el.scrollHeight;}
$("#logBtn").addEventListener("click",()=>{const o=$("#bar").classList.toggle("logopen");$("#logBtn").setAttribute("aria-pressed",o);});
const VIM={count:"",pending:"",rec:null,macros:{},lastReg:null,last:null,yank:null,replaying:0};
const MODEL={edit:"INSERT",medit:"INSERT",child:"INSIDE",sib:"AFTER",before:"BEFORE",cmd:"COMMAND"};
function updateMode(){const el=$("#vMode"),m=BAR.mode;
  el.className="vmode"+(m==="edit"||m==="medit"?" insert":m==="cmd"?" cmd":m==="child"?" inside":m==="sib"?" after":m==="before"?" before":"");
  el.innerHTML=(VIM.rec?`<i class="rec" title="Recording @${VIM.rec.reg}"></i>`:"")+(m?MODEL[m]:"NORMAL");
  const side=[];if(VIM.rec)side.push(`rec @${VIM.rec.reg}`);if(S.multi.size)side.push(`<b>${S.multi.size} selected</b>`);if(VIM.count||VIM.pending)side.push(VIM.count+VIM.pending);
  $("#vSide").innerHTML=side.join(" · ");}
const KEYS={idle:[["i","edit classes"],["Tab","add inside"],["o","add after"],["hjkl","walk"],["dd yy p","cut copy paste"],[".","repeat"],["/","select by class"],["qa…q @a","macro"],[":","command"]],
  edit:[["Enter","done"],["Tab","done, then add inside"],["␣>␣","children right here"],["Esc","undo changes"]],
  medit:[["Enter","apply to all"],["!cls","removes a class"],["Esc","cancel"]],
  child:[["Enter","add"],["Tab","add, then go inside it"],["⇧Tab","add, then add after it"],["Esc","cancel"]],
  sib:[["Enter","add"],["Tab","add, then go inside it"],["⇧Tab","add another after"],["Esc","cancel"]],
  before:[["Enter","add"],["Esc","cancel"]],
  cmd:[["Enter","run"],["|","pipe into the next command"],["Esc","cancel"]]};
function renderKeys(){const m=BAR.mode||"idle";
  $("#bKeys").innerHTML=KEYS[m].map(([k,d])=>`<span><kbd>${k}</kbd>${d}</span>`).join("")+(m==="child"||m==="sib"?`<span style="margin-left:auto">try <b class="k-kit">@card*2</b> or <b class="k-pat">btn</b> <b class="k-content">"Buy"</b></span>`:"");}
const PAINTRX=/\s+|[^\s()>+^"|]*\*!?[A-Za-z_]\w*(?:(?:==|!=|>=|<=|>|<)[^\s()+^"|]+)?|[^\s()>+^"]*"[^"]*"?|\)(?:\*\d+)?|\(|[>+^|]|[^\s()>+^"|]+/g;
function paintBar(){const v=bIn.value,cmd=BAR.mode==="cmd";
  bHl.innerHTML=(v.match(PAINTRX)||[]).map((t,i)=>{if(/^\s+$/.test(t))return t;
    if(t==="|")return`<span class="k-op">|</span>`;
    if(cmd&&(/^[:/]/.test(t)||/^(sel|s|add|rm|set|toggle|inc|dec|data|run|go|lo|hi|dark|light|theme|play|wrap|dup|del|undo|redo|new|state|fit|w|e!|reg|help|q)$/.test(t)))return`<span class="k-pat">${esc(t)}</span>`;
    if(/^[>+^(]$|^\)/.test(t)||/^\*\d+$/.test(t))return`<span class="k-op">${esc(t)}</span>`;
    const raw=t.replace(/^!/,"");const ok=valid(raw)||(cmd&&/^[A-Za-z_]\w*(=.*)?$/.test(raw)),m=raw.match(/^((?:(?:dark|light|lo|hi|mob|desk|hov|prs|foc|on):)+)(.*)$/);
    const body=(t[0]==="!"?"!":"")+(m?`<span class="k-var">${esc(m[1])}</span>${esc(m[2])}`:esc(raw));
    return`<span class="k-${ok?catOf(raw):"bad"}">${body}</span>`;}).join("");
  bHl.style.transform=`translateX(${-bIn.scrollLeft}px)`;updateMode();renderKeys();}
function idleBar(){const f=S.sel&&find(S.sel);bIn.value=S.multi.size>1?"":f?f.n.t.join(" "):"";
  bIn.placeholder=S.multi.size>1?`${S.multi.size} elements selected · i to add classes to all`:f?"":"Click an element, or press j";BAR.target=S.sel;paintBar();pop.hidden=true;}
function openBar(mode,seed,clear){
  if(mode!=="cmd"&&!(S.sel&&find(S.sel))){S.sel=S.screens[0].root.id;}
  if(mode==="edit"&&S.multi.size>1)mode="medit";
  BAR.mode=mode;BAR.target=S.sel;BAR.snap=clone(S.screens);BAR.made=[];BAR.cancel=false;
  const f=S.sel&&find(S.sel);BAR.motion=f?motionKey(f.n.t):"";
  bIn.value=mode==="edit"&&!clear&&f?(f.n.t.length?f.n.t.join(" ")+" ":""):"";
  if(seed)bIn.value+=seed;
  bIn.placeholder=mode==="child"?"What goes inside? lip7, btn \"Buy\", @card*2 …":mode==="sib"||mode==="before"?"What goes next to it?":mode==="medit"?`Classes to add to ${S.multi.size} elements · !cls removes`:mode==="cmd"?"":"Classes";
  bIn.focus();bIn.setSelectionRange(bIn.value.length,bIn.value.length);
  if(seed&&mode!=="cmd")barInput();else{VIEW={tgt:mode==="child"||mode==="sib"||mode==="before"?S.sel:null,made:new Set(),match:new Set()};render();paintBar();if(mode==="cmd")suggest();}}
const motionKey=t=>t.filter(x=>/^(in-|stg|loop-)/.test(strip(x))).join(" ");
function topSplit(T){let d=0;for(let i=0;i<T.length;i++){if(T[i]==="(")d++;else if(T[i][0]===")")d--;else if(T[i]===">"&&d===0)return[T.slice(0,i),T.slice(i+1)];}return[T,null];}
function splitDiff(T){const add=[],rm=[];for(const t of T){if(/^[>+^()]/.test(t))continue;if(t[0]==="!"&&t.length>1)rm.push(t.slice(1));else add.push(t);}return{add,rm};}
function applyDiff(n,add,rm){n.t=n.t.filter(t=>!rm.includes(t)&&!rm.some(r=>r.endsWith("*")&&t.startsWith(r.slice(0,-1))));for(const t of add)if(!n.t.includes(t))n.t.push(t);}
function matchSel(q){const T=lex(q).filter(t=>t&&!/^[>+^()]/.test(t));if(!T.length)return[];let scope=null;const want=[];
  for(const t of T){const m=t.match(/^in:(.+)$/);if(m)scope=screenBy(m[1]);else want.push(t);}
  const ids=[];walk((n,p,i,sc)=>{if(scope&&sc!==scope)return;if(!want.length&&!scope)return;
    if(want.every(w=>w[0]==='"'?n.t.some(x=>x[0]==='"'&&x.toLowerCase().includes(w.slice(1,-1).toLowerCase())):w.endsWith("*")?n.t.some(x=>x.startsWith(w.slice(0,-1))):w[0]==="@"?false:n.t.includes(w)))ids.push(n.id);});
  return ids;}
function cmdSelQuery(v){const first=v.split("|")[0].trim();if(first.startsWith("/"))return first.slice(1);const m=first.match(/^:\s*(?:sel|s)\s+(.*)$/);return m?m[1]:null;}
function barInput(){paintBar();if(!BAR.mode)return;const v=bIn.value;
  if(BAR.mode==="cmd"){const q=cmdSelQuery(v);VIEW={tgt:null,made:new Set(),match:new Set(q?matchSel(q):[])};render();suggest();return;}
  S.screens=clone(BAR.snap);
  const f=find(BAR.target);if(!f){render();return;}
  const T=lex(v);let made=[];
  if(BAR.mode==="medit"){const{add,rm}=splitDiff(T);for(const id of S.multi){const x=find(id);if(x)applyDiff(x.n,add,rm);}}
  else if(BAR.mode==="edit"){const[own,kids]=topSplit(T);f.n.t=own.filter(t=>!/^[+^()]/.test(t)&&t[0]!==")");if(kids&&kids.length){made=build(kids);f.n.k.push(...made);}
    const mk=motionKey(f.n.t);if(mk!==BAR.motion){BAR.motion=mk;if(mk)playIds(f.n);}}
  else if(T.length){made=build(T);if(BAR.mode==="child")f.n.k.push(...made);else if(f.p)f.p.k.splice(f.i+(BAR.mode==="before"?0:1),0,...made);else made=[];
    const mk=made.map(m=>motionKey(m.t)).join("|");if(mk!==BAR.motion){BAR.motion=mk;made.forEach(playIds);}}
  BAR.made=made;VIEW={tgt:BAR.mode==="edit"||BAR.mode==="medit"?null:BAR.target,made:new Set(made.map(m=>m.id)),match:new Set()};
  render();suggest();}
function closeBar(){BAR.mode=null;BAR.snap=null;BAR.made=[];VIEW={tgt:null,made:new Set(),match:new Set()};pop.hidden=true;}
function recordStep(step){if(VIM.rec&&!VIM.replaying)VIM.rec.steps.push(step);}
function commit(next){if(!BAR.mode)return;const v=bIn.value.trim(),mode=BAR.mode;
  recordStep({commit:{mode,text:bIn.value,next}});
  if(mode==="cmd"){closeBar();bIn.blur();render();if(v&&v!==":"&&v!=="/"){log(v,"in");runPipeline(v);}return;}
  const changed=JSON.stringify(S.screens)!==JSON.stringify(BAR.snap);
  if(changed)pushUndo(BAR.snap);
  const made=BAR.made;
  if(changed){if(mode==="edit"){const old=findIn(BAR.snap,BAR.target),cur=find(BAR.target);if(old&&cur){const add=cur.n.t.filter(t=>!old.t.includes(t)),rm=old.t.filter(t=>!cur.n.t.includes(t));
        VIM.last=made.length?{k:"child",src:topSplit(lex(bIn.value))[1].join(" ")}:{k:"diff",add,rm};}}
    else if(mode==="medit"){VIM.last={k:"diff",...splitDiff(lex(bIn.value))};log(`changed ${S.multi.size} elements`,"ok");}
    else VIM.last={k:mode,src:bIn.value};}
  if(mode!=="edit"&&mode!=="medit"&&!made.length&&!next){closeBar();bIn.blur();render();return;}
  if(made.length&&(mode!=="edit"||next)){S.sel=made[made.length-1].id;S.multi.clear();}
  closeBar();
  if(next){render();openBar(next);}else{bIn.blur();render();}}
function cancel(){if(!BAR.mode)return;recordStep({cancel:true});if(BAR.mode!=="cmd")S.screens=BAR.snap;closeBar();bIn.blur();render();}
function playIds(n){const ids=new Set();(function w(x){ids.add(x.id);x.k.forEach(w);})(n);S.play={ids,until:performance.now()+1800};}
function playAll(){S.play={ids:null,until:performance.now()+2600};render();}

/* suggestions */
let SUG={list:[],i:0,start:0,end:0,moved:false};
function tokenAt(){const v=bIn.value,pos=bIn.selectionStart;const q=(v.slice(0,pos).match(/"/g)||[]).length;if(q%2)return null;
  let s=pos;while(s>0&&!/[\s()>+^|]/.test(v[s-1]))s--;let e=pos;while(e<v.length&&!/[\s()>+^|]/.test(v[e]))e++;return{start:s,end:e,pre:v.slice(s,pos)};}
function suggest(){const v=bIn.value;let list=[];
  if(BAR.mode==="cmd"&&!/\|/.test(v)&&!v.startsWith("/")&&!/^:\s*(sel|s|add|rm)\s/.test(v)){const q=v.trim();list=CMDS.filter(([k])=>k.startsWith(q)&&k.trim()!==q).slice(0,8).map(([k,d])=>({k,d,full:true}));SUG={list,i:0,start:0,end:v.length,moved:false,pre:q};}
  else{const t=tokenAt();if(!t||!t.pre||t.pre===":"||t.pre==="/"){pop.hidden=true;SUG.list=[];return;}
    let raw=t.pre.replace(/^[/!]/,""),lead=t.pre.slice(0,t.pre.length-raw.length);
    const vm=raw.match(/^((?:(?:dark|light|lo|hi|mob|desk|hov|prs|foc|on):)*)(.*)$/),pfx=lead+vm[1],q=vm[2];
    const pool=FLAT.filter(x=>!(vm[1]&&(x.k[0]==="@"||x.g==="States & variants"||x.g==="Interaction")));
    let a=pool.filter(x=>x.k.startsWith(q)&&pfx+x.k!==t.pre);
    if(a.length<8&&q.length>1)a=a.concat(pool.filter(x=>!x.k.startsWith(q)&&(x.k.includes(q)||x.d.toLowerCase().includes(q.toLowerCase()))));
    if(!q)a=[];
    const seen=new Set();list=a.filter(x=>!seen.has(x.k)&&seen.add(x.k)).slice(0,8).map(x=>({k:pfx+x.k,d:x.d}));
    SUG={list,i:0,start:t.start,end:t.end,moved:false,pre:t.pre};}
  if(!list.length){pop.hidden=true;return;}
  pop.innerHTML=list.map((s,i)=>{const at=SUG.pre?s.k.indexOf(SUG.pre):-1;const code=at>=0&&SUG.pre?esc(s.k.slice(0,at))+`<mark>${esc(SUG.pre)}</mark>`+esc(s.k.slice(at+SUG.pre.length)):esc(s.k);
    const cat=s.full?"pat":catOf(s.k.replace(/^[/!]/,""));return`<button type="button" role="option" data-i="${i}" aria-selected="${i===0}" class="k-${cat}"><i></i><code>${code}</code><span>${esc(s.d)}</span></button>`;}).join("");
  pop.hidden=false;}
function moveSug(d){SUG.i=(SUG.i+d+SUG.list.length)%SUG.list.length;SUG.moved=true;pop.querySelectorAll("button").forEach((b,i)=>b.setAttribute("aria-selected",i===SUG.i));pop.children[SUG.i].scrollIntoView({block:"nearest"});}
function acceptSug(i){const s=SUG.list[i];if(!s)return;const v=bIn.value;
  if(s.full){bIn.value=s.k;bIn.setSelectionRange(s.k.length,s.k.length);pop.hidden=true;barInput();return;}
  const head=v.slice(0,SUG.start)+s.k+" ",tail=v.slice(SUG.end).replace(/^ /,"");bIn.value=head+tail;bIn.setSelectionRange(head.length,head.length);pop.hidden=true;barInput();}
function insertToken(k){
  if(k[0]==="@"&&BAR.mode!=="child"&&BAR.mode!=="sib"){if(BAR.mode)commit(null);openBar("child",k+" ");return;}
  if(!BAR.mode)openBar("edit");
  const v=bIn.value;bIn.value=v+(v&&!/\s$/.test(v)?" ":"")+k+" ";bIn.setSelectionRange(bIn.value.length,bIn.value.length);barInput();bIn.focus();}
bIn.addEventListener("input",barInput);
bIn.addEventListener("scroll",()=>{bHl.style.transform=`translateX(${-bIn.scrollLeft}px)`;});
bIn.addEventListener("keyup",e=>{if(/^(Arrow(Left|Right)|Home|End)$/.test(e.key)){paintBar();if(BAR.mode)suggest();}});
bIn.addEventListener("focus",()=>{if(!BAR.mode)openBar("edit");});
bIn.addEventListener("keydown",e=>{
  const open=!pop.hidden&&SUG.list.length;
  if(open&&e.key==="ArrowDown"){moveSug(1);e.preventDefault();return;}
  if(open&&e.key==="ArrowUp"){moveSug(-1);e.preventDefault();return;}
  if(e.key==="Escape"){if(open){pop.hidden=true;e.preventDefault();return;}BAR.cancel=true;cancel();e.preventDefault();return;}
  if(e.key==="Tab"){e.preventDefault();if(open&&!e.shiftKey){acceptSug(SUG.i);return;}
    if(BAR.mode==="cmd"||BAR.mode==="medit")return;commit(e.shiftKey?"sib":"child");return;}
  if(e.key==="Enter"){e.preventDefault();if(open&&SUG.moved){acceptSug(SUG.i);return;}commit(null);}
  if(BAR.mode==="cmd"&&e.key==="Backspace"&&(bIn.value===":"||bIn.value==="/")){e.preventDefault();cancel();}});
bIn.addEventListener("blur",()=>{if(BAR.mode&&!BAR.cancel&&!VIM.replaying)commit(null);});
pop.addEventListener("pointerdown",e=>e.preventDefault());
pop.addEventListener("click",e=>{const b=e.target.closest("[data-i]");if(b)acceptSug(+b.dataset.i);});

/* ── commands ── */
function toast(t){const el=$("#toast");el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>{el.hidden=true;},1600);}
function splitPipes(v){const out=[];let cur="",q=false;for(const ch of v){if(ch==='"')q=!q;if(ch==="|"&&!q){out.push(cur);cur="";}else cur+=ch;}out.push(cur);return out.map(s=>s.trim()).filter(Boolean);}
function runPipeline(v){for(const seg of splitPipes(v)){const s=seg.replace(/^:/,"").trim();if(!runCmd(s))break;}render();}
function runCmd(s){if(s.startsWith("/"))s="sel "+s.slice(1);
  const[c,...a]=s.split(/\s+/);const arg=a.join(" ");const T=targets();
  switch(c){
    case"sel":case"s":{const ids=matchSel(arg);S.multi=new Set(ids);if(ids.length){S.sel=ids[0];}log(ids.length?`${ids.length} element${ids.length>1?"s":""} with ${arg}`:`nothing has ${arg}`,ids.length?"ok":"err");return true;}
    case"add":case"rm":{if(!T.length){log("select something first","err");return false;}pushUndo();const toks=lex(arg).filter(t=>!/^[>+^()]/.test(t));
      T.forEach(f=>applyDiff(f.n,c==="add"?toks:[],c==="rm"?toks:[]));VIM.last={k:"diff",add:c==="add"?toks:[],rm:c==="rm"?toks:[]};log(`${c==="add"?"added":"removed"} ${arg} on ${T.length}`,"ok");return true;}
    case"set":{const m=arg.match(/^([A-Za-z_]\w*)\s*=?\s*(.*)$/);if(!m){log("try :set CART=3","err");return false;}S.data[m[1]]=parseVal(m[2]);log(`${m[1]} = ${JSON.stringify(S.data[m[1]])}`,"ok");return true;}
    case"toggle":S.data[arg]=!truthy(S.data[arg]);log(`${arg} = ${S.data[arg]}`,"ok");return true;
    case"inc":case"dec":{const[k,n]=arg.split(/\s+/);S.data[k]=(+S.data[k]||0)+(c==="inc"?1:-1)*(+n||1);log(`${k} = ${S.data[k]}`,"ok");return true;}
    case"data":log(Object.entries(S.data).map(([k,v])=>`${k}=${JSON.stringify(v)}`).join("  ")||"no data yet");return true;
    case"lo":S.lofi=true;return true;case"hi":S.lofi=false;return true;case"dark":S.dark=true;return true;case"light":S.dark=false;return true;
    case"theme":if(THEMES[arg]){useTheme(arg);return true;}log("themes: "+Object.keys(THEMES).join(", "),"err");return false;
    case"play":playAll();return true;case"fit":fit();return true;
    case"dup":dupN(1);return true;case"del":delN(1);return true;case"undo":undo();return true;case"redo":redo();return true;
    case"state":if(["idle","hov","prs","on"].includes(arg)){S.state=arg;return true;}log("states: idle, hov, prs, on","err");return false;
    case"wrap":{const f=S.sel&&find(S.sel);if(!f||!f.p)return false;pushUndo();const w={id:nid(),t:arg?lex(arg):["col","gap-3"],k:[f.n]};f.p.k.splice(f.i,1,w);S.sel=w.id;return true;}
    case"go":{const sc=screenBy(arg);if(!sc){log(`no screen called ${arg}`,"err");return false;}S.sel=sc.root.id;S.multi.clear();render();center();return true;}
    case"run":runProto(arg?screenBy(arg):null);return true;
    case"new":{const w=arg.split(/\s+/).filter(Boolean);let k=(w[0]||"phone").toLowerCase();if(k==="mobile")k="phone";
      if(!DEVS[k]){log("try :new phone, :new tablet, :new desktop or :new canvas","err");return false;}w.shift();pushUndo();
      const nm=w.join(" ").replace(/^"|"$/g,"")||DEVS[k].label+" "+(S.screens.length+1);
      const sc=screen(nm,DEVS[k].dev,NEWSRC[k]);S.screens.push(sc);S.sel=sc.root.id;S.multi.clear();log(`added ${nm}`,"ok");render();fit();return true;}
    case"size":{const sc=curScreen();let m;if(!arg){log(`${sc.name} is ${sc.w}×${sc.h}`);return true;}pushUndo();
      if(DEVS[arg]||arg==="mobile"){const P=DEVS[devKey(arg==="mobile"?"phone":arg)];sc.w=P.w;sc.h=P.h;sc.dev=P.dev;}
      else if((m=arg.match(/^(\d+)\s*[x×*, ]\s*(\d+)$/))){sc.w=clamp(+m[1],200,3000);sc.h=clamp(+m[2],200,4000);}
      else if((m=arg.match(/^([wh])\s*([+-]?)(\d+)$/))){const key=m[1]==="w"?"w":"h",v=+m[3];sc[key]=clamp(m[2]==="+"?sc[key]+v:m[2]==="-"?sc[key]-v:v,200,4000);}
      else{log("try :size 390x844, :size tablet or :size h+200","err");S.undo.pop();return false;}
      if(sc.dev!=="canvas"&&!DEVS[arg])sc.dev=devFor(sc.w);log(`${sc.name} is now ${sc.w}×${sc.h}`,"ok");return true;}
    case"name":{const sc=curScreen();const nm=arg.replace(/^"|"$/g,"").trim();if(!nm){log(`this screen is called ${sc.name}`);return true;}pushUndo();log(`renamed ${sc.name} to ${nm}`,"ok");sc.name=nm;return true;}
    case"def":case"ab":{const m=arg.match(/^(@?)([a-z][a-z0-9-]*)\s*=?\s*(.*)$/);if(!m){log("try :def hero-card col gap-4 p-6","err");return false;}return defUser(m[2],m[3],!!m[1]);}
    case"undef":case"unab":return undefUser(arg);
    case"draw":return startDraw(arg);
    case"path":{const m=arg.match(/^([a-z][a-z0-9-]*)\s+(.+)$/);if(!m||!/^[Mm]/.test(m[2])){log("try :path wave2 M0 50 C 30 0, 70 100, 100 50","err");return false;}S.paths[m[1]]={d:m[2],vb:"0 0 100 100"};syncPaths();log("path-"+m[1]+" ready","ok");return true;}
    case"unpath":if(S.paths[arg]){delete S.paths[arg];syncPaths();log("removed path-"+arg,"ok");return true;}log(arg+" isn't one of your paths","err");return false;
    case"mk":{const name=arg.trim(),T=targets();if(!T.length){log("select something first","err");return false;}
      const keep=t=>/^[>+^()]/.test(t)||["content","act","data"].includes(catOf(t))||t===name;const toks=T[0].n.t.filter(t=>!keep(t));
      if(!toks.length){log("nothing to bundle: the selection has no style classes","err");return false;}
      if(!defUser(name,toks.join(" "),false))return false;pushUndo();
      for(const f of T){const same=toks.every(t=>f.n.t.includes(t));if(!same&&f!==T[0])continue;f.n.t=[name,...f.n.t.filter(t=>!toks.includes(t))];}
      log(`${name} = ${toks.join(" ")} · now on ${T.length} element${T.length>1?"s":""}`,"ok");return true;}
    case"kit":{const name=arg.trim(),f=S.sel&&find(S.sel);if(!f){log("select something first","err");return false;}return defUser(name,serNode(f.n),true);}
    case"drop":{const sc=arg?screenBy(arg):curScreen();if(!sc){log(`no screen called ${arg}`,"err");return false;}return dropScreen(sc);}
    case"w":try{localStorage.setItem(SAVEKEY,JSON.stringify({screens:S.screens,data:S.data,theme:S.theme,uid:UID,brand:THEMES,style:S.style,assets:S.assets,user:USER,paths:S.paths}));log("saved in this browser","ok");}catch(_){log("this browser won't let the page save","err");}return true;
    case"e!":try{localStorage.removeItem(SAVEKEY);}catch(_){}S.screens=sampleScreens();S.data={NAME:"Sam",CART:2,TAB:1,SAVED:false,SHEET:false,TOAST:false,HIDEDOCK:false};S.sel=S.screens[0].root.id;S.multi.clear();S.undo=[];log("reloaded the sample","ok");render();fit();return true;
    case"reg":{const r=Object.entries(VIM.macros);log(r.length?r.map(([k,v])=>`@${k}: ${v.length} steps`).join("  "):"no macros yet. Record one with qa … q");return true;}
    case"q":case"q!":case"wq":log("Nothing to quit. You're home.","ok");return true;
    case"help":log("NORMAL: h j k l walk · i edit · Tab or I inside · o after · O before · dd delete · yy copy · p paste after · P paste inside · x drop last class · . repeat · 3. repeat on 3 · u undo · / select · n N cycle · qa…q record · @a play · gr run · zz center");return true;
    default:log(`not a command: ${c}`,"err");return false;}}
function curScreen(){const f=S.sel&&find(S.sel);return f?f.sc:S.screens[0];}
function dropScreen(sc){if(S.screens.length<2){log("keep at least one screen","err");return false;}pushUndo();const i=S.screens.indexOf(sc);S.screens.splice(i,1);
  S.sel=(S.screens[i]||S.screens[i-1]).root.id;S.multi.clear();log(`deleted ${sc.name} · u brings it back`,"ok");toast(`Deleted ${sc.name} · press u to undo`);render();return true;}
function select(id){if(BAR.mode)commit(null);S.sel=id;S.multi.clear();S.state="idle";render();}
function dupN(n){const T=targets().filter(f=>f.p);if(!T.length)return;pushUndo();let last;for(const f of T)for(let r=0;r<n;r++){const c=reid(clone(f.n));f.p.k.splice(f.p.k.indexOf(f.n)+1,0,c);last=c;}if(!S.multi.size)S.sel=last.id;render();}
function delN(n){let T=targets().filter(f=>f.p);if(!T.length){const f=S.sel&&find(S.sel);if(f&&!f.p)dropScreen(f.sc);return;}pushUndo();
  if(!S.multi.size&&n>1){const f=T[0];const gone=f.p.k.splice(f.i,n);VIM.yank=gone.map(clone);S.sel=(f.p.k[f.i]||f.p.k[f.i-1]||f.p).id;}
  else{VIM.yank=T.map(f=>clone(f.n));const f0=T[0];for(const f of T){const j=f.p.k.indexOf(f.n);if(j>=0)f.p.k.splice(j,1);}S.multi.clear();S.sel=(f0.p.k[f0.i]||f0.p.k[f0.i-1]||f0.p).id;}
  VIM.last={k:"del"};render();}
function yank(n){const T=targets();if(!T.length)return;if(!S.multi.size&&n>1&&T[0].p){VIM.yank=T[0].p.k.slice(T[0].i,T[0].i+n).map(clone);}else VIM.yank=T.map(f=>clone(f.n));log(`copied ${VIM.yank.length} element${VIM.yank.length>1?"s":""}`);}
function paste(where){if(!VIM.yank)return;const f=S.sel&&find(S.sel);if(!f)return;if(where==="after"&&!f.p)where="inside";pushUndo();
  const nodes=VIM.yank.map(x=>reid(clone(x)));if(where==="inside")f.n.k.push(...nodes);else f.p.k.splice(f.i+1,0,...nodes);S.sel=nodes[nodes.length-1].id;S.multi.clear();render();}
function dropLast(n){const T=targets();if(!T.length)return;pushUndo();T.forEach(f=>{for(let r=0;r<n;r++)f.n.t.pop();});VIM.last={k:"x"};render();}
function repeat(n){const L=VIM.last;if(!L){log("nothing to repeat yet","err");return;}
  let T=targets();if(!T.length)return;
  if(!S.multi.size&&n>1&&T[0].p&&(L.k==="diff"||L.k==="x"))T=T[0].p.k.slice(T[0].i,T[0].i+n).map(x=>find(x.id));
  pushUndo();
  if(L.k==="diff")T.forEach(f=>applyDiff(f.n,L.add,L.rm));
  else if(L.k==="x")T.forEach(f=>f.n.t.pop());
  else if(L.k==="del"){render();delN(n);return;}
  else{let last;for(const f of T)for(let r=0;r<n;r++){const made=build(L.src);if(L.k==="child")f.n.k.push(...made);else if(f.p)f.p.k.splice(f.p.k.indexOf(f.n)+(L.k==="before"?0:1),0,...made);last=made[made.length-1];}
    if(last&&!S.multi.size)S.sel=last.id;}
  render();}
function undo(){if(!S.undo.length)return;S.redo.push(clone(S.screens));S.screens=S.undo.pop();if(S.sel&&!find(S.sel))S.sel=null;S.multi=new Set([...S.multi].filter(id=>find(id)));render();}
function redo(){if(!S.redo.length)return;S.undo.push(clone(S.screens));S.screens=S.redo.pop();if(S.sel&&!find(S.sel))S.sel=null;render();}
function nav(dir,move){const f=S.sel&&find(S.sel);if(!f){S.sel=S.screens[0].root.id;return;}
  if(move){if(!f.p)return;const j=f.i+(dir==="up"?-1:1);if(j<0||j>=f.p.k.length)return;pushUndo();f.p.k.splice(f.i,1);f.p.k.splice(j,0,f.n);return;}
  let id=null;
  if(dir==="left")id=f.p&&f.p.id;
  else if(dir==="right")id=f.n.k[0]&&f.n.k[0].id;
  else if(f.p){const j=f.i+(dir==="up"?-1:1);id=f.p.k[j]&&f.p.k[j].id;}
  else{const si=S.screens.indexOf(f.sc)+(dir==="up"?-1:1);id=S.screens[si]&&S.screens[si].root.id;}
  if(id){S.sel=id;S.state="idle";}}
function cycle(d){const ids=[...S.multi];if(!ids.length)return;const i=ids.indexOf(S.sel);S.sel=ids[(i+d+ids.length)%ids.length];render();center();}

/* ── vim normal mode ── */
function replay(reg){const steps=VIM.macros[reg];if(!steps){log(`@${reg} is empty`,"err");return;}if(VIM.replaying>3)return;
  VIM.lastReg=reg;VIM.replaying++;
  try{for(const st of steps){
    if(st.key)normalKey({key:st.key,ctrlKey:st.ctrl,metaKey:false,shiftKey:st.shift,altKey:st.alt,preventDefault(){}},true);
    else if(st.commit){const{mode,text,next}=st.commit;if(BAR.mode!==mode&&!(mode==="medit"&&BAR.mode==="edit")){if(BAR.mode){BAR.cancel=true;cancel();}openBar(mode==="medit"?"edit":mode);}
      bIn.value=text;barInput();commit(next);}
    else if(st.cancel)cancel();}}
  finally{VIM.replaying--;}
  log(`played @${reg}`,"ok");}
function normalKey(e,replaying){const k=e.key,ctrl=e.ctrlKey||e.metaKey;
  if(["Shift","Control","Alt","Meta","CapsLock"].includes(k))return false;
  if(VIM.rec&&!replaying&&!(k==="q"&&!VIM.pending))VIM.rec.steps.push({key:k,ctrl,shift:e.shiftKey,alt:e.altKey});
  const p=VIM.pending;VIM.pending="";
  const done=()=>{render();return true;};
  if(p==="q"){if(/^[a-z]$/.test(k)){VIM.rec={reg:k,steps:[]};log(`recording @${k} · press q to stop`);}updateMode();return true;}
  if(p==="@"){VIM.count="";replay(k==="@"?VIM.lastReg:k);return true;}
  if(/^[1-9]$/.test(k)||(k==="0"&&VIM.count)){VIM.count+=k;updateMode();return true;}
  const n=Math.max(1,parseInt(VIM.count||"1",10));VIM.count="";
  if(p==="d"){if(k==="d")delN(n);updateMode();return true;}
  if(p==="y"){if(k==="y")yank(n);updateMode();return true;}
  if(p==="c"){if(k==="c")openBar("edit",null,true);updateMode();return true;}
  if(p==="g"){if(k==="g"){S.sel=S.screens[0].root.id;S.multi.clear();done();center();}else if(k==="r")runProto(null);else if(k==="m"){updateMode();openBar("cmd","mk ");return true;}else if(k==="K"){updateMode();openBar("cmd","kit ");return true;}else if(k==="d"){updateMode();startDraw();return true;}updateMode();return true;}
  if(p==="z"){if(k==="z")center();else if(k==="f")fit();updateMode();return true;}
  if(ctrl){const kk=k.toLowerCase();if(kk==="r"){redo();return true;}if(kk==="z"){e.shiftKey?redo():undo();return true;}if(kk==="d"){dupN(n);return true;}return false;}
  const move=e.altKey;
  switch(k){
    case"h":case"ArrowLeft":for(let i=0;i<n;i++)nav("left");return done();
    case"l":case"ArrowRight":for(let i=0;i<n;i++)nav("right");return done();
    case"j":case"ArrowDown":for(let i=0;i<n;i++)nav("down",move);return done();
    case"k":case"ArrowUp":for(let i=0;i<n;i++)nav("up",move);return done();
    case"J":nav("down",true);return done();case"K":nav("up",true);return done();
    case"i":case"a":case"Enter":openBar("edit");return true;
    case"I":openBar("child");return true;
    case"Tab":openBar(e.shiftKey?"sib":"child");return true;
    case"o":openBar("sib");return true;case"O":openBar("before");return true;
    case"x":dropLast(n);return true;case"p":paste("after");return true;case"P":paste("inside");return true;
    case"u":undo();return true;case".":repeat(n);return true;
    case"/":openBar("cmd","/");return true;case":":openBar("cmd",":");return true;
    case"q":if(VIM.rec){VIM.macros[VIM.rec.reg]=VIM.rec.steps;log(`saved @${VIM.rec.reg} · ${VIM.rec.steps.length} steps`,"ok");VIM.lastReg=VIM.rec.reg;VIM.rec=null;}else VIM.pending="q";updateMode();return true;
    case"@":case"d":case"y":case"c":case"g":case"z":VIM.pending=k;updateMode();return true;
    case"n":cycle(1);return true;case"N":cycle(-1);return true;
    case"Escape":if(S.multi.size){S.multi.clear();return done();}if(S.state!=="idle"){S.state="idle";return done();}updateMode();return true;
    case"\\":S.lofi=!S.lofi;return done();
    case"Delete":case"Backspace":delN(n);return true;
    case"?":$("#cq").focus();return true;
    default:return false;}}

/* ── run the prototype ── */
const PLAYER={open:false,sc:null,hist:[]};
const pStage=$("#pStage");
function runProto(sc){if(BAR.mode)commit(null);sc=sc||(S.sel&&find(S.sel)&&find(S.sel).sc)||S.screens[0];
  PLAYER.open=true;PLAYER.hist=[];PLAYER.start=sc;$("#player").hidden=false;pStage.innerHTML="";log(`▶ running from ${sc.name}`,"ok");showScreen(sc,"fade");}
function closeRun(){PLAYER.open=false;$("#player").hidden=true;pStage.innerHTML="";log("■ stopped");render();}
function showScreen(sc,tr){PLAYER.sc=sc;const ids=new Set();(function w(x){ids.add(x.id);x.k.forEach(w);})(sc.root);S.play={ids,until:performance.now()+2000};
  render();const el=document.createElement("div");el.className="pdev";el.innerHTML=devHTML(sc,null,true);
  const old=[...pStage.children];
  if(tr&&tr!=="none"&&old.length){el.classList.add("in-"+tr);old.forEach(o=>{o.className="pdev out-"+tr;setTimeout(()=>o.remove(),440);});}else old.forEach(o=>o.remove());
  pStage.appendChild(el);sizePlayer();updatePbar();}
function redrawPlayer(){const cur=pStage.lastElementChild;if(!cur||!PLAYER.sc)return;if(cur.className!=="pdev"&&!/in-/.test(cur.className))return;const rt=cur.querySelector(".dev>.nd"),st=rt?rt.scrollTop:0;cur.innerHTML=devHTML(PLAYER.sc,null,true);const rt2=cur.querySelector(".dev>.nd");if(rt2)rt2.scrollTop=st;updatePbar();}
function sizePlayer(){const sc=PLAYER.sc;if(!sc)return;const k=Math.min((innerWidth-48)/sc.w,(innerHeight-140)/sc.h,1);
  pStage.style.width=sc.w+"px";pStage.style.height=sc.h+"px";pStage.style.transform=`scale(${k})`;pStage.className="pstage "+sc.dev;
  $("#pFrame").style.width=sc.w*k+"px";$("#pFrame").style.height=sc.h*k+"px";PLAYER.k=k;}
let lastData={};
function updatePbar(){$("#pName").textContent=PLAYER.sc.name;$("#pBack").disabled=!PLAYER.hist.length;
  $("#pData").innerHTML=Object.entries(S.data).map(([k,v])=>`<span class="${lastData[k]!==undefined&&lastData[k]!==v?"flash":""}">${esc(k)} <i>${esc(JSON.stringify(v))}</i></span>`).join("");lastData={...S.data};}
function goTo(ref,tr){if(ref==="back"){goBack();return;}const sc=screenBy(ref);if(!sc){toast(`No screen called ${ref.replace(/"/g,"")}`);return;}
  PLAYER.hist.push(PLAYER.sc);log(`→ ${sc.name}`);showScreen(sc,tr||"push");}
function goBack(){const sc=PLAYER.hist.pop();if(!sc)return;log(`← ${sc.name}`);showScreen(sc,"back");}
function act(a,tr){let m;
  if(a==="back")return goBack();
  if(a==="play"){showScreen(PLAYER.sc,"none");return;}
  if((m=a.match(/^toggle-([A-Za-z_]\w*)$/))){S.data[m[1]]=!truthy(S.data[m[1]]);}
  else if((m=a.match(/^(inc|dec)-([A-Za-z_]\w*)$/))){S.data[m[2]]=(+S.data[m[2]]||0)+(m[1]==="inc"?1:-1);}
  else if((m=a.match(/^(show|hide)-([A-Za-z_]\w*)$/))){S.data[m[2]]=m[1]==="show";}
  else if((m=a.match(/^set-([A-Za-z_]\w*)=(.*)$/))){S.data[m[1]]=parseVal(m[2]);}
  else return goTo(a,tr==="none"?"none":tr);
  log(`${a.replace(/-([A-Za-z_]\w*).*/,"")} ${Object.keys(S.data).filter(k=>a.includes(k)).map(k=>k+"="+JSON.stringify(S.data[k])).join(" ")}`);
  render();}
const TRMAP={sl:"push",sr:"back",su:"up",sd:"down"},SENS=[0,150,110,70,45,25];
function compileId(id){const f=find(id);return f?compile(f.n,{dark:S.dark,lofi:S.lofi,dev:f.sc.dev,w:f.sc.w,run:true}):null;}
let pdown=null;
pStage.addEventListener("pointerdown",e=>{const root=e.target.closest&&e.target.closest(".dev>.nd");pdown={x:e.clientX,y:e.clientY,t:e.target,root,st:root?root.scrollTop:0,scrolled:false};});
pStage.addEventListener("pointermove",e=>{if(!pdown||!pdown.root)return;const k=PLAYER.k||1,dx=(e.clientX-pdown.x)/k,dy=(e.clientY-pdown.y)/k;
  if(!pdown.scrolled){if(Math.abs(dy)<8||Math.abs(dy)<Math.abs(dx))return;
    let x=pdown.t.closest&&pdown.t.closest(".nd");while(x&&pStage.contains(x)){const R=compileId(x.dataset.id);if(R&&(R.swipe.su||R.swipe.sd))return;x=x.parentElement&&x.parentElement.closest(".nd");}
    if(pdown.root.scrollHeight<=pdown.root.clientHeight)return;pdown.scrolled=true;}
  pdown.root.scrollTop=pdown.st-dy;});
pStage.addEventListener("pointerup",e=>{if(!pdown)return;const d=pdown;pdown=null;if(d.scrolled)return;const k=PLAYER.k||1,dx=(e.clientX-d.x)/k,dy=(e.clientY-d.y)/k,dist=Math.max(Math.abs(dx),Math.abs(dy));
  const chain=[];let x=d.t.closest&&d.t.closest(".nd");while(x&&pStage.contains(x)){chain.push(x.dataset.id);x=x.parentElement&&x.parentElement.closest(".nd");}
  if(dist>12){const dir=Math.abs(dx)>Math.abs(dy)?(dx<0?"sl":"sr"):(dy<0?"su":"sd");
    for(const id of chain){const R=compileId(id);if(R&&R.swipe[dir]){if(dist>=SENS[R.sens[dir]||3]){const tgt=R.swipe[dir];log(`swipe ${dir}`);tgt==="back"?goBack():goTo(tgt,R.tr||TRMAP[dir]);}return;}}
    return;}
  for(const id of chain){const R=compileId(id);if(R&&R.click.length){const go=()=>R.click.forEach(a=>act(a,R.tr));R.delay?setTimeout(go,R.delay):go();return;}}});
$("#pClose").addEventListener("click",closeRun);
$("#pBack").addEventListener("click",goBack);
$("#pRestart").addEventListener("click",()=>{PLAYER.hist=[];showScreen(PLAYER.start,"fade");});
addEventListener("resize",()=>{if(PLAYER.open)sizePlayer();});

/* ── canvas input ── */
let drag=null,spaceDown=false;
let rdrag=null,mdrag=null;
function atOf(n){return n.t.findIndex(t=>/^at--?\d+,-?\d+$/.test(t));}
function atNode(el){let x=el;while(x&&x.classList&&x.classList.contains("nd")){const f=find(x.dataset.id);if(f&&atOf(f.n)>=0)return f;x=x.parentElement&&x.parentElement.closest(".nd");}return null;}
let sdrag=null;
vp.addEventListener("pointerdown",e=>{
  if(e.target.closest("input,textarea"))return;
  if(e.button===0&&!spaceDown){
    const rz=e.target.closest(".rz");if(rz){e.preventDefault();if(BAR.mode)commit(null);const sc=S.screens[+rz.dataset.s];rdrag={sc,si:+rz.dataset.s,ax:rz.dataset.rz,sx:e.clientX,sy:e.clientY,w0:sc.w,h0:sc.h,snap:clone(S.screens),moved:false};vp.setPointerCapture(e.pointerId);document.body.classList.add("rzing");return;}
    const nb=e.target.closest("[data-newdev]");if(nb){e.preventDefault();runPipeline("new "+nb.dataset.newdev);return;}
    const dx=e.target.closest("[data-delscr]");if(dx){e.preventDefault();const sc=S.screens[+dx.dataset.delscr];if(sc)dropScreen(sc);return;}
    const nd0=!e.shiftKey&&e.target.closest(".nd"),af=nd0&&atNode(nd0);
    if(af){const t=af.n.t[atOf(af.n)].match(/^at-(-?\d+),(-?\d+)$/);mdrag={id:af.n.id,sx:e.clientX,sy:e.clientY,x0:+t[1],y0:+t[2],snap:clone(S.screens),moved:false};vp.setPointerCapture(e.pointerId);}}
  if(e.button===1||spaceDown){drag={sx:e.clientX,sy:e.clientY,x:S.vp.x,y:S.vp.y};vp.classList.add("panning");vp.setPointerCapture(e.pointerId);e.preventDefault();return;}
  if(e.button!==0)return;
  const cap=e.target.closest("figcaption[data-root]");if(cap){e.preventDefault();const si=+cap.closest(".scr").dataset.s,sc=S.screens[si],id=cap.dataset.root,now=performance.now();
    if(lastCap&&lastCap.id===id&&now-lastCap.t<420){lastCap=null;select(id);renameFromCaption(id);return;}lastCap={id,t:now};
    sdrag={sc,si,sx:e.clientX,sy:e.clientY,x0:sc.x,y0:sc.y,snap:clone(S.screens),moved:false};vp.setPointerCapture(e.pointerId);select(id);return;}
  const nd=e.target.closest(".nd");
  if(nd){e.preventDefault();if(e.shiftKey){if(BAR.mode)commit(null);const id=nd.dataset.id;if(!S.multi.size&&S.sel)S.multi.add(S.sel);S.multi.has(id)?S.multi.delete(id):S.multi.add(id);S.sel=id;render();return;}select(nd.dataset.id);return;}
  if(BAR.mode)commit(null);
  drag={sx:e.clientX,sy:e.clientY,x:S.vp.x,y:S.vp.y,click:true};vp.classList.add("panning");vp.setPointerCapture(e.pointerId);});
vp.addEventListener("pointermove",e=>{
  if(sdrag){const d=sdrag,s=S.vp.s,dx=(e.clientX-d.sx)/s,dy=(e.clientY-d.sy)/s;if(!d.moved&&Math.hypot(dx,dy)<4)return;
    if(!d.moved){d.moved=true;lastCap=null;document.body.classList.add("moving");}d.sc.x=Math.round((d.x0+dx)/8)*8;d.sc.y=Math.round((d.y0+dy)/8)*8;
    const fig=world.querySelector(`.scr[data-s="${d.si}"]`);if(fig){fig.style.left=d.sc.x+"px";fig.style.top=d.sc.y+"px";}placeTag();return;}
  if(rdrag){const d=rdrag,s=S.vp.s,sc=d.sc;let w=d.w0+(e.clientX-d.sx)/s,h=d.h0+(e.clientY-d.sy)/s;
    if(d.ax==="c"&&e.shiftKey){const k=Math.max(w/d.w0,h/d.h0);w=d.w0*k;h=d.h0*k;}
    if(d.ax!=="b")sc.w=Math.round(clamp(w,200,3000)/2)*2;if(d.ax!=="r")sc.h=Math.round(clamp(h,200,4000)/2)*2;d.moved=true;
    if(sc.dev!=="canvas")sc.dev=devFor(sc.w);schedRender();return;}
  if(mdrag){const d=mdrag,s=S.vp.s,dx=(e.clientX-d.sx)/s,dy=(e.clientY-d.sy)/s;if(!d.moved&&Math.hypot(dx,dy)<3)return;
    if(!d.moved){d.moved=true;if(S.sel!==d.id){S.sel=d.id;S.multi.clear();render();}document.body.classList.add("moving");}
    const snap=e.altKey?1:4;d.x=Math.round((d.x0+dx)/snap)*snap;d.y=Math.round((d.y0+dy)/snap)*snap;
    const el=document.getElementById("n-"+d.id);if(el){el.style.left=d.x+"px";el.style.top=d.y+"px";}placeTag();$("#seltag").textContent=`at-${d.x},${d.y}`;return;}
  if(drag){S.vp.x=drag.x+e.clientX-drag.sx;S.vp.y=drag.y+e.clientY-drag.sy;if(Math.hypot(e.clientX-drag.sx,e.clientY-drag.sy)>3)drag.click=false;applyVP();return;}
  const nd=e.target.closest(".nd");const id=nd?nd.dataset.id:null;
  if(id!==S.hov){const old=S.hov&&document.getElementById("n-"+S.hov);if(old)old.classList.remove("is-hov");S.hov=id;if(nd)nd.classList.add("is-hov");}});
vp.addEventListener("pointerup",()=>{
  if(sdrag){const d=sdrag;sdrag=null;document.body.classList.remove("moving");if(d.moved){pushUndo(d.snap);normScreens();render();}return;}
  if(rdrag){const d=rdrag;rdrag=null;document.body.classList.remove("rzing");if(d.moved){pushUndo(d.snap);log(`${d.sc.name} is now ${d.sc.w}×${d.sc.h}`,"ok");}render();return;}
  if(mdrag){const d=mdrag;mdrag=null;document.body.classList.remove("moving");if(d.moved){const f=find(d.id);if(f){pushUndo(d.snap);f.n.t[atOf(f.n)]=`at-${d.x},${d.y}`;}render();}}
  if(!drag)return;const d=drag;drag=null;vp.classList.remove("panning");if(d.click&&(S.sel||S.multi.size)){S.sel=null;S.multi.clear();render();}});
vp.addEventListener("dragover",e=>{if(![...e.dataTransfer.types].includes("Files"))return;e.preventDefault();const nd=e.target.closest(".nd"),id=nd?nd.dataset.id:null;
  if(id!==S.hov){const old=S.hov&&document.getElementById("n-"+S.hov);if(old)old.classList.remove("is-hov");S.hov=id;if(nd)nd.classList.add("is-hov");}});
vp.addEventListener("drop",e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();const nd=e.target.closest(".nd");addFiles(e.dataTransfer.files,nd?nd.dataset.id:null);});
vp.addEventListener("dblclick",e=>{
  const rz=e.target.closest(".rz-c");if(rz){const sc=S.screens[+rz.dataset.s],P=DEVS[devKey(sc.dev)];pushUndo();sc.w=P.w;sc.h=P.h;log(`${sc.name} back to ${P.w}×${P.h}`,"ok");render();return;}
  const nd=e.target.closest(".nd");if(!nd)return;select(nd.dataset.id);openBar("edit");
  const v=bIn.value,q=v.indexOf('"');if(q>=0){const q2=v.indexOf('"',q+1);bIn.setSelectionRange(q+1,q2>q?q2:v.length);}});
vp.addEventListener("wheel",e=>{e.preventDefault();
  if(!(e.ctrlKey||e.metaKey)){const root=e.target.closest&&e.target.closest(".dev>.nd");
    if(root&&Math.abs(e.deltaY)>=Math.abs(e.deltaX)){const can=e.deltaY>0?root.scrollTop+root.clientHeight<root.scrollHeight-1:root.scrollTop>0;
      if(can){root.scrollTop+=e.deltaY/Math.max(S.vp.s,.35);placeTag();return;}}}
  if(e.ctrlKey||e.metaKey){const s=S.vp.s,s2=clamp(s*Math.exp(-e.deltaY*.01),.12,3);S.vp.x=e.clientX-(e.clientX-S.vp.x)*(s2/s);S.vp.y=e.clientY-(e.clientY-S.vp.y)*(s2/s);S.vp.s=s2;}
  else{S.vp.x-=e.deltaX;S.vp.y-=e.deltaY;}applyVP();},{passive:false});
function zoomBy(f){const cx=innerWidth/2,cy=innerHeight/2,s=S.vp.s,s2=clamp(s*f,.12,3);S.vp.x=cx-(cx-S.vp.x)*(s2/s);S.vp.y=cy-(cy-S.vp.y)*(s2/s);S.vp.s=s2;applyVP();}
addEventListener("keydown",e=>{
  if(PLAYER.open){if(e.key==="Escape"){closeRun();e.preventDefault();}else if(e.key==="Backspace"){goBack();e.preventDefault();}else if(e.key==="r"||e.key==="R"){PLAYER.hist=[];showScreen(PLAYER.start,"fade");}return;}
  const tg=e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT")return;
  const mod=e.metaKey||e.ctrlKey;
  if(e.code==="Space"){spaceDown=true;e.preventDefault();return;}
  if(mod&&e.key==="0"){e.preventDefault();fit();return;}
  if(mod&&(e.key==="="||e.key==="+")){e.preventDefault();zoomBy(1.25);return;}
  if(mod&&e.key==="-"){e.preventDefault();zoomBy(.8);return;}
  if(normalKey(e))e.preventDefault();});
addEventListener("keyup",e=>{if(e.code==="Space")spaceDown=false;});

/* ── toolbar ── */
function renderToolbar(){document.querySelectorAll("[data-fid]").forEach(b=>b.setAttribute("aria-pressed",(b.dataset.fid==="lo")===S.lofi));
  document.querySelectorAll("[data-st]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.st===S.state));
  document.querySelectorAll("[data-bm]").forEach(b=>b.setAttribute("aria-pressed",(b.dataset.bm==="dark")===S.dark));
  document.querySelectorAll("[data-theme-k]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.themeK===S.theme));
  $("#fileSub").textContent=`Fernway app · ${S.screens.length} screens`;}
document.querySelectorAll("[data-fid]").forEach(b=>b.addEventListener("click",()=>{S.lofi=b.dataset.fid==="lo";render();}));
document.querySelectorAll("[data-st]").forEach(b=>b.addEventListener("click",()=>{S.state=b.dataset.st;render();}));
document.querySelectorAll("[data-bm]").forEach(b=>b.addEventListener("click",()=>{S.dark=b.dataset.bm==="dark";render();}));
document.querySelectorAll("[data-zoom]").forEach(b=>b.addEventListener("click",()=>{const z=b.dataset.zoom;z==="fit"?fit():zoomBy(z==="in"?1.25:.8);}));
$("#playBtn").addEventListener("click",playAll);
$("#runBtn").addEventListener("click",()=>runProto(null));
$("#themeBtn").addEventListener("click",()=>{const r=document.documentElement,dark=r.dataset.theme?r.dataset.theme==="dark":matchMedia("(prefers-color-scheme: dark)").matches;r.dataset.theme=dark?"light":"dark";});
addEventListener("resize",()=>placeTag());

log("Griddle console · press :help for keys, gr to run the prototype");
renderCheat();render();
requestAnimationFrame(()=>{fit();if(document.fonts)document.fonts.ready.then(()=>{fit();placeTag();});playAll();});

/* ── v5: free screens ── */
function placeScreens(){let right=40;for(const sc of S.screens)if(sc.x!=null)right=Math.max(right,sc.x+sc.w+96);
  for(const sc of S.screens)if(sc.x==null){sc.x=right;sc.y=40;right+=sc.w+96;}}
function worldSize(){let w=0,h=0;for(const sc of S.screens){w=Math.max(w,sc.x+sc.w+60);h=Math.max(h,sc.y+sc.h+90);}world.style.width=w+"px";world.style.height=h+"px";}
function normScreens(){const mx=Math.min(...S.screens.map(s=>s.x))-40,my=Math.min(...S.screens.map(s=>s.y))-40;
  if(mx||my){S.screens.forEach(s=>{s.x-=mx;s.y-=my;});S.vp.x+=mx*S.vp.s;S.vp.y+=my*S.vp.s;}}
var rq=0;function schedRender(){if(rq)return;rq=requestAnimationFrame(()=>{rq=0;render();});}
var lastCap=null,lastLayer=null;
function renameScreen(sc,host){if(!host)return;const old=sc.name;host.innerHTML=`<input class="capin" value="${esc(old)}" spellcheck="false" aria-label="Screen name">`;
  const i=host.querySelector("input");i.style.width=Math.max(80,old.length*9+24)+"px";i.focus();i.select();let fin=false;
  const end=ok=>{if(fin)return;fin=true;const v=i.value.trim();if(ok&&v&&v!==old){pushUndo();sc.name=v;log(`renamed ${old} to ${v}`,"ok");}render();};
  i.addEventListener("keydown",e=>{e.stopPropagation();if(e.key==="Enter"){e.preventDefault();end(true);}else if(e.key==="Escape"){e.preventDefault();end(false);}});
  i.addEventListener("input",()=>{i.style.width=Math.max(80,i.value.length*9+24)+"px";});
  i.addEventListener("blur",()=>end(true));i.addEventListener("pointerdown",e=>e.stopPropagation());i.addEventListener("dblclick",e=>e.stopPropagation());}
function renameFromCaption(id){const f=find(id);if(!f)return;renameScreen(f.sc,world.querySelector(`figcaption[data-root="${id}"] .capn`));}

/* ── v5: floating add menu ── */
const addPop=$("#addPop"),addBtn=$("#addScr");
function toggleAdd(open){open=open===undefined?addPop.hidden:open;addPop.hidden=!open;addBtn.setAttribute("aria-expanded",open);
  if(open){const r=addBtn.getBoundingClientRect();addPop.style.left=Math.max(12,r.left-6)+"px";addPop.style.top=(r.bottom+10)+"px";}}
addBtn.addEventListener("click",e=>{e.stopPropagation();toggleAdd();});
addPop.addEventListener("click",e=>{const b=e.target.closest("[data-newdev]");if(!b)return;toggleAdd(false);runPipeline("new "+b.dataset.newdev);});
document.addEventListener("pointerdown",e=>{if(!addPop.hidden&&!addPop.contains(e.target)&&!addBtn.contains(e.target))toggleAdd(false);});
addEventListener("keydown",e=>{if(e.key==="Escape"&&!addPop.hidden){toggleAdd(false);}},true);

/* ── v5: raw tab ── */
const prettyCSS=l=>l.replace(/\{/,"{\n  ").replace(/;(?=.)/g,";\n  ").replace(/\}$/,"\n}");
function selRules(id){const re=new RegExp("^#n-"+id+"(?![\\w-])");return $("#gen").textContent.split("\n").filter(l=>re.test(l));}
function refreshRawGen(){const f=S.sel&&find(S.sel),s=$("#rawSel");if(s&&f){const r=selRules(f.n.id);s.textContent=r.length?r.map(prettyCSS).join("\n"):"/* no styles yet */";}
  const a=$("#rawAll");if(a&&a.closest("details").open)a.textContent=$("#gen").textContent.split("\n").map(prettyCSS).join("\n");
  const c=$("#rawCount");if(c)c.textContent=$("#gen").textContent.split("\n").filter(Boolean).length;}
function renderRaw(){const el=$("#rawBody");if(!el||$("#paneRaw").hidden)return;const ae=document.activeElement;
  if(ae&&el.contains(ae)&&/TEXTAREA|INPUT/.test(ae.tagName)){refreshRawGen();return;}
  const f=S.sel&&find(S.sel),openAll=$("#rawAll")&&$("#rawAll").closest("details").open;
  const rows=[...Object.entries(USER.pats).map(([k,v])=>`<div class="urow"><code class="k-pat">${esc(k)}</code><input data-upat="${esc(k)}" value="${esc(v)}" spellcheck="false" aria-label="${esc(k)} classes"><button class="ib sm" data-udel="${esc(k)}" title="Remove ${esc(k)}"><span class="ms">close</span></button></div>`),
    ...Object.entries(USER.kits).map(([k,v])=>`<div class="urow"><code class="k-kit">@${esc(k)}</code><input data-ukit="${esc(k)}" value="${esc(v)}" spellcheck="false" aria-label="@${esc(k)} tree"><button class="ib sm" data-udel="${esc(k)}" title="Remove @${esc(k)}"><span class="ms">close</span></button></div>`)].join("");
  el.innerHTML=`<section class="ssec"><h4>Class maker</h4>
  <div class="ukeys"><span><kbd>gm</kbd>make a class from the selection</span><span><kbd>gK</kbd>save the selection as a kit</span><span><kbd>:def</kbd>name classes…</span><span><kbd>:undef</kbd>name</span></div>
  <div class="ulist">${rows||`<p class="hint">Nothing yet. Select a styled element and press <kbd>g</kbd><kbd>m</kbd>, or type below.</p>`}</div>
  <div class="uadd"><input id="uNew" placeholder="hero-card = col gap-4 p-6 r-card" spellcheck="false" autocomplete="off" aria-label="New class"></div>
  <p class="hint">Start with <code>@</code> to make a kit: <code>@promo = banner + @cards</code></p></section>
  <section class="ssec"><h4>This element <small>${f?esc(nameOf(f.n)):"nothing selected"}</small></h4>
  ${f?`<pre class="rawgen" id="rawSel"></pre><label class="rlab" for="rawEl">Extra CSS <small>nesting works, like &amp;:hover{…}</small></label><textarea id="rawEl" spellcheck="false" placeholder="letter-spacing:-0.02em;&#10;&amp;:hover{ color:var(--c-acc) }">${esc(f.n.css||"")}</textarea>`:`<p class="hint">Select an element to see the CSS its classes make.</p>`}</section>
  <section class="ssec"><h4>Your CSS <small>every .class becomes a class you can type</small></h4>
  <textarea id="rawCss" class="tall" spellcheck="false" placeholder=".tilt{ rotate:-2deg }&#10;.glow{ box-shadow:0 0 40px var(--c-pri) }">${esc(USER.css)}</textarea>
  <p class="hint">Colors are <code>var(--c-pri)</code>, <code>var(--c-ink)</code>, <code>var(--c-acc)</code>…, fonts <code>var(--f-disp)</code> and <code>var(--f-body)</code>. Your rules win over built-in classes.</p></section>
  <section class="ssec"><h4>Everything <small><span id="rawCount"></span> rules</small><button class="mini" id="rawCopy" style="margin-left:auto">Copy all</button></h4>
  <details${openAll?" open":""}><summary>Show the generated CSS</summary><pre class="rawgen tall" id="rawAll"></pre></details></section>`;
  refreshRawGen();}
var rawT=0,rawUndo=null;
$("#rawBody").addEventListener("focusin",e=>{if(e.target.id==="rawEl"){pushUndo();}});
$("#rawBody").addEventListener("input",e=>{const t=e.target;clearTimeout(rawT);
  if(t.id==="rawEl"){rawT=setTimeout(()=>{const f=S.sel&&find(S.sel);if(f){f.n.css=t.value.trim();render();}},200);}
  else if(t.id==="rawCss"){rawT=setTimeout(()=>{USER.css=t.value;applyUserCSS();syncUser();render();},250);}});
$("#rawBody").addEventListener("change",e=>{const t=e.target;if(t.dataset.upat){defUser(t.dataset.upat,t.value,false);render();}if(t.dataset.ukit){defUser(t.dataset.ukit,t.value,true);render();}});
$("#rawBody").addEventListener("keydown",e=>{const t=e.target;if(t.id!=="uNew"||e.key!=="Enter")return;e.preventDefault();
  const m=t.value.match(/^\s*(@?)([a-z][a-z0-9-]*)\s*=?\s*(.+)$/);if(!m){log("write it like hero-card = col gap-4 p-6","err");return;}
  if(defUser(m[2],m[3],!!m[1])){t.value="";render();renderRaw();}});
$("#rawBody").addEventListener("click",e=>{const d=e.target.closest("[data-udel]");if(d){undefUser(d.dataset.udel);render();renderRaw();return;}
  if(e.target.closest("#rawCopy")){const txt=$("#gen").textContent.split("\n").map(prettyCSS).join("\n")+"\n\n/* your CSS */\n"+USER.css;
    (navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(()=>toast("Copied all the CSS"),()=>toast("Couldn't copy here"));}});
$("#rawBody").addEventListener("toggle",e=>{if(e.target.tagName==="DETAILS")refreshRawGen();},true);

/* ── v5: start up ── */
for(const[k,v]of Object.entries(USER.pats))PAT[k]=lex(v);
for(const[k,v]of Object.entries(USER.kits))KITS[k]=v;
applyUserCSS();syncUser();render();fit();

/* ── v6: Tailwind palette in Style ── */
var twMode="bg";
function twPalette(){return`<section class="ssec"><h4>Tailwind colors <small>click to apply</small></h4>
  <div class="seg twseg" role="group" aria-label="Apply as">${[["bg","Fill"],["fg","Text"],["b","Border"]].map(([k,l])=>`<button data-twm="${k}" aria-pressed="${twMode===k}">${l}</button>`).join("")}</div>
  <div class="twgrid">${Object.entries(TWC).map(([n,sh])=>`<div class="twrow"><span>${n}</span>${Object.entries(sh).map(([s,h])=>`<button data-tw="${n}-${s}" style="background:${h}" title="${twMode}-${n}-${s} · ${h}" aria-label="${n} ${s}"></button>`).join("")}</div>`).join("")}</div>
  <p class="hint">Type them too: <code>bg-rose-500</code>, <code>text-slate-600</code>, <code>border-zinc-200</code>, <code>bg-sky-500/20</code>. In lo-fi they turn gray.</p></section>`;}
function applyColor(tok){const T=targets();if(!T.length){toast("Select something first");return;}const pre=tok.split("-")[0];
  const same=t=>{const b=t.replace(/^[a-z0-9]+:/,"");if(b!==t)return false;const tw=twColor(b,false);if(tw&&TWPROP[pre]===tw.prop)return true;const m=b.match(/^(bg|fg|b|bt|bb|text|border)-([a-z]+)(?:\/\d+)?$/);return!!(m&&ROLE.has(m[2])&&TWPROP[m[1]]===TWPROP[pre]);};
  pushUndo();for(const f of T){f.n.t=f.n.t.filter(t=>!same(t));f.n.t.push(tok);}log(`${tok} on ${T.length}`,"ok");render();}
$("#styleBody").addEventListener("click",e=>{const m=e.target.closest("[data-twm]");if(m){twMode=m.dataset.twm;renderStyle();return;}
  const b=e.target.closest("[data-tw]");if(b){const k=e.shiftKey?"fg":e.altKey?"b":twMode;applyColor(k+"-"+b.dataset.tw);}});

/* ── v7: draw a stroke, keep it as a class ── */
var DRAW=null;
function startDraw(name){name=String(name||"").trim().replace(/^path-/,"");if(!name){let i=1;while(pathOf("stroke"+i))i++;name="stroke"+i;}
  if(!/^[a-z][a-z0-9-]*$/.test(name)){log("path names are lowercase, like squiggle","err");return false;}
  if(PATHS[name]){log(`${name} is a built-in path`,"err");return false;}
  if(BAR.mode)commit(null);DRAW={name,pts:[],on:false};let ov=$("#drawOv");
  if(!ov){document.body.insertAdjacentHTML("beforeend",`<div id="drawOv" hidden><svg><path/></svg><div class="dhint"><span class="ms">gesture</span><b></b><small>Esc cancels</small></div></div>`);ov=$("#drawOv");bindDraw(ov);}
  ov.querySelector("path").setAttribute("d","");ov.querySelector("b").textContent=`Draw path-${name} on any screen`;ov.hidden=false;log(`draw path-${name} on any screen · Esc cancels`);return true;}
function endDraw(){const ov=$("#drawOv");if(ov)ov.hidden=true;DRAW=null;}
function rdp(pts,eps){if(pts.length<3)return pts;const a=pts[0],b=pts[pts.length-1];let md=0,mi=0;const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1;
  for(let i=1;i<pts.length-1;i++){const d=Math.abs(dy*pts[i][0]-dx*pts[i][1]+b[0]*a[1]-b[1]*a[0])/L;if(d>md){md=d;mi=i;}}
  if(md>eps){const l=rdp(pts.slice(0,mi+1),eps),r=rdp(pts.slice(mi),eps);return l.slice(0,-1).concat(r);}return[a,b];}
function smoothD(p){const f=n=>Math.round(n*10)/10;if(p.length<3)return`M${f(p[0][0])} ${f(p[0][1])} L${f(p[p.length-1][0])} ${f(p[p.length-1][1])}`;
  let d=`M${f(p[0][0])} ${f(p[0][1])}`;for(let i=1;i<p.length-1;i++){const m=[(p[i][0]+p[i+1][0])/2,(p[i][1]+p[i+1][1])/2];d+=` Q${f(p[i][0])} ${f(p[i][1])} ${f(m[0])} ${f(m[1])}`;}
  const l=p[p.length-1];return d+` L${f(l[0])} ${f(l[1])}`;}
function bindDraw(ov){const path=ov.querySelector("path");
  ov.addEventListener("pointerdown",e=>{if(!DRAW||e.button!==0)return;e.preventDefault();ov.style.pointerEvents="none";const hit=document.elementsFromPoint(e.clientX,e.clientY);ov.style.pointerEvents="";
    const dev=hit.find(x=>x.classList&&x.classList.contains("dev"));if(!dev||!world.contains(dev)){toast("Start the stroke on a screen");return;}
    const nd=hit.find(x=>x.classList&&x.classList.contains("nd")&&dev.contains(x));let box=nd;while(box&&getComputedStyle(box).position==="static"){const up=box.parentElement&&box.parentElement.closest(".nd");box=up&&dev.contains(up)?up:null;}
    const root=dev.querySelector(":scope>.nd"),host=box||root;
    DRAW.on=true;DRAW.host=host;DRAW.base=getComputedStyle(host).position==="static"?dev:host;DRAW.pts=[[e.clientX,e.clientY]];ov.setPointerCapture(e.pointerId);path.setAttribute("d",`M${e.clientX} ${e.clientY}`);});
  ov.addEventListener("pointermove",e=>{if(!DRAW||!DRAW.on)return;const l=DRAW.pts[DRAW.pts.length-1];if(Math.hypot(e.clientX-l[0],e.clientY-l[1])<2)return;DRAW.pts.push([e.clientX,e.clientY]);path.setAttribute("d",path.getAttribute("d")+` L${e.clientX} ${e.clientY}`);});
  ov.addEventListener("pointerup",()=>{if(!DRAW||!DRAW.on)return;const D=DRAW;D.on=false;if(D.pts.length<3){toast("Too short. Draw a longer stroke.");path.setAttribute("d","");return;}
    const s=S.vp.s,br=D.base.getBoundingClientRect(),loc=D.pts.map(([x,y])=>[(x-br.left)/s-(D.base.clientLeft||0),(y-br.top)/s-(D.base.clientTop||0)]);
    const xs=loc.map(p=>p[0]),ys=loc.map(p=>p[1]),pad=4,x0=Math.min(...xs)-pad,y0=Math.min(...ys)-pad,w=Math.max(12,Math.max(...xs)-x0+pad),h=Math.max(12,Math.max(...ys)-y0+pad);
    const pts=rdp(loc.map(([x,y])=>[x-x0,y-y0]),1.2);
    pushUndo();S.paths[D.name]={d:smoothD(pts),vb:`0 0 ${Math.round(w)} ${Math.round(h)}`};const f=find(D.host.dataset.id);
    const n={id:nid(),t:[`path-${D.name}`,`at-${Math.round(x0)},${Math.round(y0)}`,`w-[${Math.round(w)}px]`,`h-[${Math.round(h)}px]`,"sw-3"],k:[]};
    if(f)f.n.k.push(n);S.sel=n.id;S.multi.clear();log(`path-${D.name} saved · use it anywhere`,"ok");endDraw();syncPaths();render();});}
addEventListener("keydown",e=>{if(e.key==="Escape"&&DRAW){endDraw();log("drawing cancelled");e.stopPropagation();e.preventDefault();}},true);
function syncPaths(){let g=VOCAB.find(x=>x[0]==="Paths");if(!g){g=["Paths",[]];VOCAB.splice(VOCAB.findIndex(x=>x[0]==="Canvas")+1,0,g);}
  g[1]=[...Object.keys(PATHS).map(k=>["path-"+k,"Built-in stroke"]),...Object.keys(S.paths).map(k=>["path-"+k,"Your stroke"]),["sw-4","Stroke width 4px"],["draw","Draws itself in"],["stroke-rose-500","Stroke color (fg- works too)"],["fill-amber-300","Fill a closed path"],['path-"M0 50 L100 50"',"Any SVG path"]];
  FLAT.length=0;VOCAB.forEach(([gg,l])=>l.forEach(([k,d])=>FLAT.push({k,d,g:gg})));renderCheat();}
function pathsSection(){const all=[...Object.keys(PATHS).map(k=>[k,{d:PATHS[k],vb:"0 0 100 100"},false]),...Object.entries(S.paths).map(([k,v])=>[k,v,true])];
  return`<section class="ssec"><h4>Paths <small>strokes you can type</small></h4><div class="pgrid">${all.map(([k,v,mine])=>`<button class="pth-tile${mine?" mine":""}" data-pth="${esc(k)}" title="path-${esc(k)}"><svg viewBox="${v.vb}" preserveAspectRatio="xMidYMid meet"><path d="${esc(v.d)}" vector-effect="non-scaling-stroke"/></svg><code>${esc(k)}</code></button>`).join("")}</div>
  <div class="srow" style="margin-top:8px"><button class="mini" id="pDraw">Draw a path</button><span class="hint" style="margin:0">or <kbd>g</kbd><kbd>d</kbd>, or <code>:draw name</code></span></div>
  <p class="hint">Click a path to put it on the selection. Color it with <code>fg-</code> or <code>stroke-</code>, set width with <code>sw-4</code>, fill with <code>fill-</code>, and add <code>draw</code> to animate it in.</p></section>`;}
$("#styleBody").addEventListener("click",e=>{const t=e.target.closest("[data-pth]");if(t){if(!targets().length){toast("Select something first");return;}runPipeline("add path-"+t.dataset.pth);return;}if(e.target.closest("#pDraw"))startDraw();});
syncPaths();

function fixDraw(){document.querySelectorAll(".pth.draw path").forEach(p=>{const svg=p.ownerSVGElement,vb=svg.viewBox.baseVal;if(!vb||!vb.width)return;const sx=svg.clientWidth/vb.width,sy=svg.clientHeight/vb.height;if(!sx||!sy)return;
  const L=p.getTotalLength();let sum=0,prev=null;for(let i=0;i<=80;i++){const q=p.getPointAtLength(L*i/80),pt=[q.x*sx,q.y*sy];if(prev)sum+=Math.hypot(pt[0]-prev[0],pt[1]-prev[1]);prev=pt;}
  p.style.setProperty("--len",Math.ceil(sum+6)+"px");});}
new MutationObserver(()=>fixDraw()).observe(document.body,{childList:true,subtree:true});fixDraw();

window.__G={S,build,find,render,lex,matchSel,runCmd,VIM,USER,KITS,PAT,valid,VOCAB,catOf};
})();
