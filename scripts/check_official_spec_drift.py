#!/usr/bin/env python3
"""Read-only official OpenAPI drift check. Never sends brokerage credentials or updates specs."""
import hashlib
import json
from pathlib import Path
import sys
import urllib.request
import urllib.error

ROOT=Path(__file__).resolve().parents[1]
DOMAINS=("common","krstock","gbstock")
AFFECTED={"/gbstock/inquiry/v1/buyableAmount","/gbstock/inquiry/v1/unexecuted",
          "/gbstock/inquiry/v1/balance","/gbstock/inquiry/v1/reservedInquiry"}
MAX_BYTES=8*1024*1024

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def operation_changes(old,new):
    a=old["paths"]; b=new["paths"]
    changes=[]
    for path in sorted(a.keys()&b.keys()):
        x=a[path].get("post",{}); y=b[path].get("post",{})
        parts=[key for key in ("operationId","deprecated","requestBody","responses") if x.get(key)!=y.get(key)]
        if parts:changes.append({"path":path,"changed_sections":parts})
    return {"added_paths":sorted(b.keys()-a.keys()),"removed_paths":sorted(a.keys()-b.keys()),
            "changed_operations":changes,"affected_foreign_paths":sorted(AFFECTED&((a.keys()^b.keys())|{x["path"] for x in changes}))}

def check(domain):
    path=ROOT/"specs"/(domain+".openapi.json")
    old=json.loads(path.read_text())
    url="https://www.nhplug.com/openapi-docs/"+domain+"/openapi.json"
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    try:
        with opener.open(urllib.request.Request(url,headers={"Accept":"application/json"}),timeout=8) as r:
            if r.geturl()!=url:raise ValueError("redirect")
            raw=r.read(MAX_BYTES+1)
        if len(raw)>MAX_BYTES:raise ValueError("size")
        new=json.loads(raw)
        if not isinstance(new.get("paths"),dict) or not new["paths"]:raise ValueError("shape")
        delta=operation_changes(old,new)
        changed=any(delta[k] for k in ("added_paths","removed_paths","changed_operations"))
        return {"domain":domain,"status":"REVIEW_REQUIRED" if changed else "NO_OPERATION_DRIFT_DETECTED",
                "sha256":hashlib.sha256(raw).hexdigest(),**delta}
    except urllib.error.HTTPError as e:
        return {"domain":domain,"status":"SPEC_UNAVAILABLE","http_status":e.code}
    except (OSError,ValueError,KeyError,TypeError,AttributeError):
        return {"domain":domain,"status":"SPEC_UNAVAILABLE"}

def main():
    results=[check(domain) for domain in DOMAINS]
    print(json.dumps({"source":"www.nhplug.com","mode":"READ_ONLY_NO_SPEC_UPDATE","results":results}))
    return 0 if all(r["status"]=="NO_OPERATION_DRIFT_DETECTED" for r in results) else 2
if __name__=="__main__":sys.exit(main())
