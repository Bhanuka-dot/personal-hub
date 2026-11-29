"""Safari 15 (iPhone 7) has no color-mix(). Add -rgb triplet tokens and a plain rgba() fallback
declaration in front of every declaration that uses color-mix. Modern browsers still use color-mix."""
import re, sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read()

def triplet(v):
    v = v.strip()
    if v.startswith('#'):
        h = v[1:]
        if len(h) in (3, 4): h = ''.join(c*2 for c in h[:3])
        h = h[:6]
        return ','.join(str(int(h[i:i+2], 16)) for i in (0, 2, 4))
    m = re.match(r'rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)', v)
    return ','.join(m.groups()) if m else None

def mix_fallback(m):
    a, pct, b = m.group(1).strip(), float(m.group(2)), m.group(3).strip()
    al = ('%.2f' % (pct/100)).rstrip('0').rstrip('.')
    va = re.fullmatch(r'var\((--[\w-]+)\)', a)
    if va: return 'rgba(var(%s-rgb),%s)' % (va.group(1), al)
    if b != 'transparent' and pct < 50: return b          # light tint of a literal over a token: use the token
    t = triplet(a)
    return 'rgba(%s,%s)' % (t, al) if t else b

MIX = re.compile(r'color-mix\(\s*in srgb\s*,\s*([^,]+?)\s+([\d.]+)%\s*,\s*([^()]+?(?:\([^()]*\))?)\s*\)')

def fix_style(css):
    # tokens with literal colours -> add -rgb twin
    def tok(m):
        name, val = m.group(1), m.group(2)
        if name.endswith('-rgb'): return m.group(0)
        t = triplet(val)
        return m.group(0) + (';%s-rgb:%s' % (name, t) if t else '')
    css = re.sub(r'(--[\w-]+):\s*(#[0-9A-Fa-f]{3,8}|rgba?\([^)]*\))', tok, css)
    # fallback declaration before each color-mix declaration
    def decl(m):
        prop, val = m.group(1), m.group(2)
        fb = MIX.sub(mix_fallback, val)
        if 'color-mix' in fb: raise SystemExit('unhandled: ' + val)
        return '%s:%s;%s:%s' % (prop, fb, prop, val)
    css = re.sub(r'(?<=[{;\s])([a-z-]+)\s*:\s*([^;{}]*color-mix[^;{}]*)', decl, css)
    return css

s = re.sub(r'(<style[^>]*>)(.*?)(</style>)', lambda m: m.group(1) + fix_style(m.group(2)) + m.group(3), s, flags=re.S)
# --x:var(--y) anywhere (CSS rules and inline styles) -> carry the -rgb twin along
s = re.sub(r'(--[\w-]+):\s*var\((--[\w-]+)\)(?!-rgb)', lambda m: m.group(0) if m.group(1).endswith('-rgb') else '%s:var(%s);%s-rgb:var(%s-rgb)' % (m.group(1), m.group(2), m.group(1), m.group(2)), s)
# dynamic JS inline styles
s = s.replace("style=\"--c:var('+c+')\"", "style=\"--c:var('+c+');--c-rgb:var('+c+'-rgb)\"")
open(P, 'w', encoding='utf-8').write(s)
left = len(re.findall(r'color-mix', s)); fb = len(re.findall(r'-rgb\),', s))
print(P, 'color-mix kept:', left, 'fallbacks:', fb)
