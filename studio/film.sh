#!/bin/sh
# makes film.mjs, tail.js and words.mjs from Emoji Comics Builder, so that the panel's videos and previews are the tool's: studio/film.sh path/to/emoji-comics-builder.html
python3 - "$1" "$(dirname "$0")" <<'P'
import json, re, sys
s = open(sys.argv[1]).read(); d = sys.argv[2]
def take(name):
    m = re.search(r'^  ((?:async )?function ' + name + r'\(.*?^  \})$', s, re.S | re.M); return re.sub(r'^  ', '', m.group(1), flags=re.M)
head = '// made from Emoji Comics Builder by film.sh: change it there, not here\n'
open(d + '/film.mjs', 'w').write(head + '\n'.join(take(n) for n in ('fitToScreen', 'tailOf', 'followTails', 'mp4Of')) + '\nexport ' + take('filmOf') + '\n')
open(d + '/tail.js', 'w').write(head + "// keeps a balloon's tail on its emoji in the panel's preview, where a comic's own scripts are left out\n" + take('tailOf') + '\n' + take('followTails') + "\nmatchMedia('(prefers-reduced-motion: reduce)').matches || followTails(document.querySelector('svg'), tailOf);\n")
emoji, names = (json.loads(re.search(r'^  const ' + k + r' = (\[.*?\]);', s, re.M).group(1)) for k in ('EMOJI', 'EMOJI_NAMES'))
open(d + '/words.mjs', 'w').write(head + "// a comic's words, for people who can't see it\nexport const NAMES = new Map(" + json.dumps(list(zip(emoji, names)), ensure_ascii=False, separators=(',', ':')) + ');\nexport ' + take('wordsIn') + '\nexport ' + take('readable') + '\n')
P
