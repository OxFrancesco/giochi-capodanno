# Runs every shader of shaders.blood through glslangValidator, without a browser: python3 glsl_check.py
import re, glob, os, subprocess
here = os.path.dirname(os.path.abspath(__file__))
src, out = here + '/../src/render/', here + '/../../out/glsl/'
os.makedirs(out, exist_ok=True)
text = {}
for f in glob.glob(src + 'glsl_*.blood'):
    for m in re.finditer(r'const (GLSL_\w+): str = """\n(.*?)\n?"""', open(f).read(), re.S): text[m[1]] = m[2] + '\n'
code = open(src + 'shaders.blood').read()
mesh = re.search(r'fn mesh_shader.*?compile\(q, defines, \[(.*?)\], \[(.*?)\]\)', code, re.S)
body = code[code.index('let ids'):code.index('let all: Vec<Shader>')]
bad = 0
for i, line in enumerate(l for l in body.split('\n') if 'compile(' in l or 'mesh_shader(' in l):
    d = re.search(r'"(.*?)"', line)
    d = d[1].replace('\\n', '\n') if d else ''
    lists = re.findall(r'\[(.*?)\]', line) or [mesh[1], mesh[2]]
    for q in (0, 1, 2):
        for kind, parts in zip(('vert', 'frag'), lists):
            f = f'{out}{i}.{q}.{kind}'
            open(f, 'w').write(f'#version 300 es\n#define QUALITY {q}\n{d}' + text['GLSL_HEAD'] + ''.join(text[p.strip()] for p in parts.split(',')))
            r = subprocess.run(['glslangValidator', f], capture_output=True, text=True)
            if r.returncode and q == 2 or r.returncode and not bad:
                bad += 1
                print(i, kind, r.stdout[:900])
print('shaders with errors:', bad)
