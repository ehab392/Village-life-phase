"""Embeds out_v2/village_v2.json houses into server.mjs and world_extras.js (/*HOUSES*/.../*END_HOUSES*/)
and copies the generated data files into the project root.  Run from the project root."""
import json, re, shutil, sys
V = json.load(open('out_v2/village_v2.json'))
MOD = json.load(open('houses/house_models.json'))['models']
for h in V['houses']: h['fp'] = MOD[h['t']]['fp']
lit = json.dumps(V['houses'], separators=(',', ':'))
def embed(path):
    s = open(path, encoding='utf-8').read()
    i = s.index('/*HOUSES*/') + len('/*HOUSES*/')
    j = i; depth = 0
    while True:
        ch = s[j]
        if ch == '[': depth += 1
        elif ch == ']':
            depth -= 1
            if depth == 0: j += 1; break
        j += 1
    k = s.index('/*END_HOUSES*/', j) + len('/*END_HOUSES*/') if s.startswith('/*END_HOUSES*/', j) else j
    s = s[:i] + lit + '/*END_HOUSES*/' + s[k:]
    open(path, 'w', encoding='utf-8').write(s); print('embedded', len(V['houses']), 'houses in', path)
for p in ('server.mjs', 'world_extras.js'): embed(p)
for f in ('village_v2.json', 'world_roads_v2.json', 'trees2_Tree_01.bin', 'trees2_Tree_02.bin', 'trees2_Tree_03.bin', 'trees2_Tree_04.bin', 'trees2_Tree_05.bin'):
    shutil.copy('out_v2/' + f, f)
print('copied data files')
