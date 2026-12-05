#!/usr/bin/env python3
"""Injects village_houses.json into world_extras.js (client) and server.mjs (server) so both
use the exact same layout.  Usage: OUT=./out python3 tools/apply_layout.py  (run from the project root)"""
import os, re, json
OUT = os.environ.get("OUT", "./out")
houses = json.load(open(f"{OUT}/village_houses.json"))
lit = json.dumps(houses, separators=(",", ":"))
p = "world_extras.js"; s = open(p, encoding="utf8").read()
s2 = re.sub(r"/\*HOUSES\*/.*?/\*END_HOUSES\*/", lambda m: "/*HOUSES*/" + lit + "/*END_HOUSES*/", s, flags=re.S)
open(p, "w", encoding="utf8").write(s2)
p = "server.mjs"; s = open(p, encoding="utf8").read()
s2 = re.sub(r"/\*HOUSES\*/.*?/\*END_HOUSES\*/", lambda m: "/*HOUSES*/" + lit + "/*END_HOUSES*/", s, flags=re.S)
if s2 == s and "/*HOUSES*/" not in s: raise SystemExit("server.mjs has no HOUSES marker yet")
open(p, "w", encoding="utf8").write(s2)
print("houses injected:", len(houses))
