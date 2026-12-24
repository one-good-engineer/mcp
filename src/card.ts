export const CARD_URI = "ui://one-good-engineer/report-v1.html";
export const CARD_META = {ui: {prefersBorder: true, csp: {connectDomains: [], resourceDomains: []}}};

// Every value is written with textContent: the report carries names from servers we do not control.
export const CARD_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MCP directory check</title><style>
:root{color-scheme:light dark;--t:light-dark(#08090a,#eef0e9);--m:light-dark(#555b54,#a4aaa3);--l:light-dark(#cfd3cb,#343a36);--ok:light-dark(#3b6b00,#c8ff62);--no:light-dark(#b3300d,#ff9b78)}
*{box-sizing:border-box}body{margin:0;padding:18px;color:var(--t);font:15px/1.5 system-ui,sans-serif}h1{margin:0;font-size:19px;line-height:1.3;letter-spacing:-.02em;overflow-wrap:anywhere}
p{margin:6px 0 0;color:var(--m)}ul{list-style:none;margin:16px 0 0;padding:0}li{display:grid;grid-template-columns:62px 1fr;gap:12px;padding:12px 0;border-top:1px solid var(--l)}
li b{font-weight:600}.ok{color:var(--ok)}.no{color:var(--no)}small{display:block;color:var(--m);font-size:13px;overflow-wrap:anywhere}button{margin-top:12px;padding:11px 16px;border:0;border-radius:3px;background:#c8ff62;color:#08090a;font:600 14px system-ui,sans-serif;cursor:pointer}button:focus-visible{outline:2px solid var(--t);outline-offset:3px}</style>
<h1 id="h">Checking the server</h1><p id="s"></p><ul id="l"></ul><button id="b" type="button" hidden>Requirements and sources</button>
<script>
const $=id=>document.getElementById(id),send=m=>parent.postMessage({jsonrpc:"2.0",...m},"*");
const el=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};
const names={claude:"Claude",chatgpt:"ChatGPT"};
function draw(r){if(!r||!Array.isArray(r.findings))return;$("h").textContent=r.address;$("s").textContent=r.summary;$("l").replaceChildren(...r.findings.map(f=>{const li=el("li",""),d=el("div",f.requirement);
d.append(el("small",names[f.platform]+(f.passed||!f.failingCount?"":" · "+f.failingCount+" failing: "+f.failingTools.join(", ")+(f.failingCount>f.failingTools.length?" and more":""))));li.append(el("b",f.passed?"Pass":"Fail",f.passed?"ok":"no"),d);return li}));$("b").hidden=false;size()}
const stop=t=>{$("h").textContent="Not checked";$("s").textContent=t;$("l").replaceChildren();size()};
const size=()=>send({method:"ui/notifications/size-changed",params:{width:document.body.scrollWidth,height:document.documentElement.offsetHeight}});
const theme=c=>{if(c&&(c.theme==="dark"||c.theme==="light"))document.documentElement.style.colorScheme=c.theme};
$("b").onclick=()=>send({id:2,method:"ui/open-link",params:{url:"https://onegoodengineer.pl/en/blog/product-in-chatgpt-claude-gemini/?utm_source=mcp&utm_medium=card"}});
addEventListener("message",e=>{if(e.source!==parent)return;const m=e.data;if(!m||m.jsonrpc!=="2.0")return;
if(m.id===1&&m.result){theme(m.result.hostContext);send({method:"ui/notifications/initialized",params:{}});size()}
else if(m.method==="ui/notifications/tool-result"){const p=m.params||{};if(p.structuredContent)draw(p.structuredContent);else stop(p.content&&p.content[0]&&p.content[0].text||"No result.")}
else if(m.method==="ui/notifications/tool-cancelled")stop("The check was cancelled.");
else if(m.method==="ui/notifications/host-context-changed")theme(m.params);
else if(m.method==="ping"||m.method==="ui/resource-teardown")send({id:m.id,result:{}})});
send({id:1,method:"ui/initialize",params:{protocolVersion:"2026-01-26",appInfo:{name:"One Good Engineer",version:"1.0.0"},appCapabilities:{}}});
</script></html>`;
