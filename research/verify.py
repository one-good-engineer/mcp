# Repeats 40 servers from a survey run with a client that shares no code with survey.ts. Usage: python3 research/verify.py <output dir>
import json,random,re,sys,urllib.request
from concurrent.futures import ThreadPoolExecutor
d=json.load(open(sys.argv[1]+"/results.json")); L=[r for r in d["results"] if r["outcome"]=="listed" and r["complete"]]
random.seed(7); pick=random.sample([r for r in L if r["failing"]["claude-hints"]],20)+random.sample([r for r in L if not any(r["failing"].values())],20)
def post(u,b,h={}):
    r=urllib.request.Request(u,json.dumps(b).encode(),{"content-type":"application/json","accept":"application/json, text/event-stream","user-agent":"mcp-directory-check/1.0",**h})
    with urllib.request.urlopen(r,timeout=20) as x: return x.headers,x.read().decode()
def parse(t):
    for c in [t]+re.findall(r"^data: ?(.*)$",t,re.M):
        try:
            j=json.loads(c)
            if "result" in j: return j["result"]
        except Exception: pass
def one(r):
    try:
        h,t=post(r["url"],{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"mcp-directory-check","version":"1"}}})
        v=parse(t)["protocolVersion"]; H={"mcp-protocol-version":v}
        if h.get("mcp-session-id"): H["mcp-session-id"]=h["mcp-session-id"]
        try: post(r["url"],{"jsonrpc":"2.0","method":"notifications/initialized"},H)
        except Exception: pass
        T=[];c=None
        while True:
            x=parse(post(r["url"],{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{"cursor":c} if c else {}},H)[1]); T+=x["tools"]; c=x.get("nextCursor")
            if not c: break
        a=[t.get("annotations") or {} for t in T]
        f={"claude-title":sum(not((t.get("title") or "").strip() or (y.get("title") or "").strip()) for t,y in zip(T,a)),"claude-hints":sum(not(y.get("readOnlyHint") is True or y.get("destructiveHint") is True) for y in a),"chatgpt-hints":sum(not all(isinstance(y.get(k),bool) for k in("readOnlyHint","destructiveHint","openWorldHint")) for y in a)}
        ok=len(T)==r["tools"] and all(f[k]==r["failing"][k] for k in f)
        return ("AGREE" if ok else "DIFF",r["name"],len(T),r["tools"],f,r["failing"])
    except Exception as e: return ("ERR",r["name"],repr(e)[:80])
R=list(ThreadPoolExecutor(8).map(one,pick))
print({k:sum(x[0]==k for x in R) for k in("AGREE","DIFF","ERR")}); [print(x) for x in R if x[0]!="AGREE"]
from collections import Counter
print(Counter(r.get("reason") for r in d["results"] if r["outcome"]=="failed").most_common())
