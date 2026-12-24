"""Repeats the sign-in survey with a client that shares no code with signin.ts. Usage: python3 research/verify_signin.py <survey output dir>"""
import json, re, sys, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlsplit

UA = {"User-Agent": "mcp-directory-check/1.0", "Accept": "application/json, text/event-stream"}

def get(url):
    for _ in range(2):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=12) as reply:
                data = json.loads(reply.read())
                return data if isinstance(data, dict) else {}
        except Exception:
            pass
    return {}

def check(url):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "verify", "version": "1"}}}).encode()
    try:
        urllib.request.urlopen(urllib.request.Request(url, body, {**UA, "Content-Type": "application/json"}), timeout=12)
        return None
    except urllib.error.HTTPError as error:
        if error.code != 401:
            return None
        header = error.headers.get("WWW-Authenticate") or ""
    except Exception:
        return None
    parts = urlsplit(url)
    root = f"{parts.scheme}://{parts.netloc}"
    pointer = re.search(r'resource_metadata="?([^",\s]+)', header)
    places = ([urljoin(url, pointer[1])] if pointer else []) + [f"{root}/.well-known/oauth-protected-resource{parts.path.rstrip('/')}", f"{root}/.well-known/oauth-protected-resource"]
    resource = next((found for found in map(get, places) if found.get("authorization_servers")), {})
    if not resource:
        return (False, False, False, False)
    issuer = urlsplit(resource["authorization_servers"][0])
    host, path = f"{issuer.scheme}://{issuer.netloc}", issuer.path.rstrip("/")
    places = [f"{host}/.well-known/oauth-authorization-server{path}", f"{host}/.well-known/openid-configuration{path}", f"{host}{path}/.well-known/openid-configuration"]
    meta = next((found for found in map(get, places) if found.get("token_endpoint") and found.get("authorization_endpoint")), {})
    document = meta.get("client_id_metadata_document_supported") is True and "none" in (meta.get("token_endpoint_auth_methods_supported") or [])
    return ("S256" in (meta.get("code_challenge_methods_supported") or []), bool(meta.get("registration_endpoint")), document, resource.get("resource") == url)

rows = [row for row in json.load(open(f"{sys.argv[1]}/signin.json"))["rows"] if row["status"] == 401]
with ThreadPoolExecutor(30) as pool:
    seen = list(pool.map(lambda row: check(row["url"]), rows))
same = differ = missing = 0
for row, mine in zip(rows, seen):
    first = (bool(row.get("s256")), bool(row.get("registration")), bool(row.get("clientDocument") and row.get("publicClient")), bool(row["matches"]))
    if mine is None: missing += 1
    elif mine == first: same += 1
    else: differ += 1; print(row["name"], first, mine)
print(f"same {same}, different {differ}, no 401 this time {missing}")
