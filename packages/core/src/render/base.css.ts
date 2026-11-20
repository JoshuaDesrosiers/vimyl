/** Canvas rules copied from the mockup <style>: `.dev`, `.nd`, `.ms`, `.pth`, `.tx`, lo-fi bars, `gin-*`/`gl-*` keyframes, `.pv-*` and `.act`. Put it before the screen CSS. */
export const BASE_CSS = String.raw`.ms{font-family:"Material Symbols Outlined";font-weight:normal;font-style:normal;line-height:1;letter-spacing:normal;text-transform:none;white-space:nowrap;direction:ltr;-webkit-font-feature-settings:"liga";font-feature-settings:"liga";font-variation-settings:'FILL' 0,'wght' 400,'opsz' 24;display:inline-block}
.dev{position:relative;overflow:hidden;background:var(--c-sur);color:var(--c-ink);font-family:var(--f-body);font-size:16px;line-height:1.4;-webkit-font-smoothing:antialiased;isolation:isolate}
.dev-mobile{border-radius:46px;box-shadow:0 0 0 11px var(--bezel),0 0 0 12px var(--line-2),0 40px 80px -24px rgba(0,0,0,.4)}
.dev-desktop{border-radius:12px;box-shadow:0 0 0 1px var(--line-2),0 40px 80px -24px rgba(0,0,0,.35)}
.dev>.nd{height:100%}
.sb{position:absolute;left:0;right:0;top:0;height:50px;display:flex;align-items:center;justify-content:space-between;padding:4px 30px 0 40px;font:600 15px/1 var(--font);color:var(--c-ink);z-index:60;pointer-events:none}
.sb .ms{font-size:17px;margin-left:3px}
.sb .island{position:absolute;left:50%;top:11px;width:122px;height:35px;border-radius:20px;background:#000;transform:translateX(-50%)}
.hb{position:absolute;left:50%;bottom:8px;width:134px;height:5px;border-radius:9px;background:var(--c-ink);opacity:.85;transform:translateX(-50%);z-index:60;pointer-events:none}
.chrome{height:36px;display:flex;align-items:center;gap:7px;padding:0 14px;background:var(--c-card);border-bottom:1px solid var(--c-line);position:relative;z-index:60}
.chrome i{width:10px;height:10px;border-radius:50%;background:var(--c-line)}
.chrome span{margin-left:12px;flex:1;max-width:420px;height:22px;border-radius:7px;background:var(--c-sur);font:12px/22px var(--font);color:var(--c-mute);padding:0 10px}
.dev-desktop>.nd{height:calc(100% - 36px)}
.dev .nd{display:flex;flex-direction:column;min-width:0;position:static;border:0 solid var(--c-line);
  transition:transform .2s cubic-bezier(.2,.8,.2,1),box-shadow .2s,background-color .2s,color .2s,opacity .2s,border-color .2s;
  animation-duration:var(--dur,.55s);animation-delay:calc(var(--dl,0ms) + var(--stg,0ms));animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.8,.2,1)}
.dev .nd.isimg{position:relative;overflow:hidden;background-color:var(--c-card)}
.dev .nd.isimg>.nd{z-index:1}
.phi{position:absolute;inset:0;background:radial-gradient(circle at 28% 22%,color-mix(in srgb,var(--c-sur) 55%,transparent),transparent 55%),radial-gradient(circle at 80% 90%,color-mix(in srgb,var(--c-acc) 40%,transparent),transparent 50%),linear-gradient(140deg,color-mix(in srgb,var(--c-acc) 75%,var(--c-sur)),color-mix(in srgb,var(--c-pri) 55%,var(--c-acc)) 48%,var(--c-pri))}
.phx{position:absolute;inset:0;width:100%;height:100%}
.phx line{stroke:var(--c-mute);stroke-width:1.2;opacity:.55;vector-effect:non-scaling-stroke}
.tx{min-width:0}
.tx.lo{display:flex;flex-wrap:wrap;gap:.42em .3em;align-items:center;justify-content:var(--tj,flex-start);padding:.18em 0}
.tx.lo i{height:.6em;border-radius:99px;background:currentColor;opacity:.3;flex:none}
.dev .nd>.ms{font-size:calc(1em + 6px)}
.dev .ms.fill{font-variation-settings:'FILL' 1,'wght' 400,'opsz' 24}
.lico{display:block;width:1.3em;height:1.3em;border-radius:50%;background:currentColor;opacity:.3;flex:none}
.dev .nd.is-hov:not(.is-sel){outline:1.5px solid var(--accent-line);outline-offset:-1.5px}
.dev .nd.is-sel{outline:2px solid var(--accent);outline-offset:-2px}
.dev .nd.is-tgt{outline:2px dashed var(--ok);outline-offset:-2px}
.dev .nd.is-new{outline:1.5px dashed var(--accent);outline-offset:-1.5px}
@keyframes gin-fade{from{opacity:0}}
@keyframes gin-up{from{opacity:0;transform:translateY(18px)}}
@keyframes gin-down{from{opacity:0;transform:translateY(-18px)}}
@keyframes gin-left{from{opacity:0;transform:translateX(-22px)}}
@keyframes gin-right{from{opacity:0;transform:translateX(22px)}}
@keyframes gin-pop{from{opacity:0;transform:scale(.86)}}
@keyframes gin-blur{from{opacity:0;filter:blur(10px)}}
@keyframes gl-pulse{50%{transform:scale(1.06)}}
@keyframes gl-float{50%{transform:translateY(-6px)}}
@keyframes gl-spin{to{transform:rotate(360deg)}}
@keyframes gl-wiggle{25%{transform:rotate(-5deg)}75%{transform:rotate(5deg)}}
@keyframes gl-bounce{40%{transform:translateY(-8px)}60%{transform:translateY(0)}80%{transform:translateY(-3px)}}
@media (prefers-reduced-motion:reduce){.dev .nd{animation:none!important;transition:none}}
.dev .nd.lz::after{content:"";position:absolute;inset:0;z-index:99;border-radius:inherit;pointer-events:none;background:linear-gradient(100deg,var(--c-line) 30%,color-mix(in srgb,var(--c-line) 55%,var(--c-card)) 50%,var(--c-line) 70%);background-size:250% 100%;animation:glz-shim 1.1s linear infinite,glz-out .35s var(--lz,0ms) forwards}
@keyframes glz-shim{from{background-position:100% 0}to{background-position:-150% 0}}
@keyframes glz-out{to{opacity:0;visibility:hidden}}
@media (prefers-reduced-motion:reduce){.dev .nd.lz::after{display:none}}
.bind{outline:none;min-width:1ch;cursor:text;flex:1}
.bind:empty::before{content:attr(data-ph);opacity:.45}
.dev .nd.is-multi:not(.is-sel){outline:1.5px dashed var(--k-data);outline-offset:-1.5px}
.dev .nd.is-match{outline:2px solid var(--k-data);outline-offset:-2px}
.pdev .nd.act{cursor:pointer}
.dev>.nd{overscroll-behavior:contain}
.phimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.dev-tablet{border-radius:30px;box-shadow:0 0 0 12px var(--bezel),0 0 0 13px var(--line-2),0 40px 80px -24px rgba(0,0,0,.4)}
.dev-tablet>.nd{margin-top:30px;height:calc(100% - 30px)}
.sb.sb-t{height:30px;padding:3px 28px 0;font-size:12.5px}
.hb.hb-t{width:200px;bottom:7px}
.dev-canvas{border-radius:10px;box-shadow:0 0 0 1px var(--line-2),0 24px 60px -24px rgba(0,0,0,.3)}
.dev .nd.ispath{position:relative;min-width:24px;min-height:24px}
.pth{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.pth path{fill:var(--pf,none);stroke:var(--ps,currentColor);stroke-width:var(--sw,3px);stroke-linecap:round;stroke-linejoin:round}
.pth.draw path{stroke-dasharray:var(--len,3000px);stroke-dashoffset:var(--len,3000px);animation:gdraw 1.4s cubic-bezier(.6,.05,.3,1) forwards}
@keyframes gdraw{to{stroke-dashoffset:0}}
`;
