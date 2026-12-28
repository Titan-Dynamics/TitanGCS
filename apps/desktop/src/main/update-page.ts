/**
 * The page of the small window that is there while a new version is got and put in place (splash.ts): the splash screen's picture
 * with its light passing over it, over a line that says how far it is. Windows' installer plays a film of it, which
 * scripts/update-film.ts makes from this very page. Black, white and orange whatever the theme, as the splash screen is.
 */
export const WIDE = 480, HIGH = 300
/** after this all of its movement starts over, in ms */
export const LOOP = 4000

/** the splash screen's layers in renderer/, the logo last */
export const PICTURES = ['splash-parts-1', 'splash-parts-2', 'splash-parts-3', 'splash-logo'] as const
/** `pictures`: the addresses of those */
export const updatePage = (pictures: readonly string[]): string => `<!doctype html><meta charset="utf-8"><title>TitanGCS</title><style>
html{height:100%;-webkit-app-region:drag;user-select:none;cursor:default}
body{margin:0;height:100%;overflow:hidden;background:#000;color:#fff;font:600 13px/24px system-ui,sans-serif}
#art{position:absolute;inset:0 0 24px;overflow:hidden}
img{position:absolute;left:4%;top:0;width:92%;height:100%;object-fit:contain}
/* as splash.css has it: what is black stays black, and the gray parts light up */
#light{position:absolute;inset:0;mix-blend-mode:color-dodge;background:linear-gradient(105deg,#0000 40%,#ddd 50%,#0000 60%);animation:light ${LOOP}ms cubic-bezier(.35,.2,.65,.8) infinite}
@keyframes light{0%{transform:translateX(-70%)}50%,to{transform:translateX(70%)}}
#foot{position:absolute;left:20px;right:20px;bottom:15px;height:24px;display:flex;gap:8px;white-space:nowrap}
#detail{font-weight:400;opacity:.6;font-variant-numeric:tabular-nums}
button{-webkit-app-region:no-drag;margin-left:auto;padding:0 12px;border:0;border-radius:4px;background:#fff2;color:inherit;font:inherit;font-size:12px}
button:hover{background:#fff4}button[hidden]{display:none}
#line{position:absolute;inset:auto 0 0;height:3px;overflow:hidden;background:#222}
#line i{display:block;height:100%;width:0;background:#ff911b;transition:width .15s}
#line.busy i{width:35%;animation:go ${LOOP / 2}ms ease-in-out infinite}@keyframes go{from{transform:translateX(-100%)}to{transform:translateX(286%)}}
/* at rest, as the film begins */
.rest #light{opacity:0;transition:opacity .3s}
@media (prefers-reduced-motion:reduce){#light{display:none}}
</style><div id="art">${pictures.map((p) => `<img src="${p}" alt="">`).join('')}<div id="light"></div></div><div id="foot"><span id="text" role="status"></span><span id="detail"></span><button onclick="window.close()">Skip</button></div><div id="line" class="busy" role="progressbar"><i></i></div><script>
function say(o){const $=(q)=>document.querySelector(q);$('#text').textContent=o.text;$('#detail').textContent=o.detail||'';$('#line').className=o.percent<0?'busy':'';$('#line i').style.width=o.percent<0?'':o.percent+'%';$('button').hidden=!o.skip;document.body.className=o.rest?'rest':''}
</script>`
