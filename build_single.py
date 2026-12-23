# -*- coding: utf-8 -*-
"""Собирает один самодостаточный mikdyad.html: CSS + шрифты + стихи + скрипт + аудио."""
import base64, pathlib, re

site = pathlib.Path(__file__).resolve().parent

def data_uri(path, mime):
    return 'data:%s;base64,%s' % (mime, base64.b64encode(path.read_bytes()).decode())

css = (site / 'style.css').read_text(encoding='utf-8')
css = re.sub(r'url\("fonts/([^"]+)"\)',
             lambda m: 'url(' + data_uri(site / 'fonts' / m.group(1), 'font/woff2') + ')', css)

poems = (site / 'poems.js').read_text(encoding='utf-8')
main = (site / 'main.js').read_text(encoding='utf-8')
html = (site / 'index.html').read_text(encoding='utf-8')

main = main.replace("'audio/theme.mp3'", "'" + data_uri(site / 'audio' / 'theme.mp3', 'audio/mpeg') + "'")
main = main.replace("'audio/reverse.mp3'", "'" + data_uri(site / 'audio' / 'reverse.mp3', 'audio/mpeg') + "'")

html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + css + '\n</style>')
html = html.replace('<script src="poems.js"></script>\n<script src="main.js"></script>',
                    '<script>\n' + poems + '\n</script>\n<script>\n' + main + '\n</script>')
html = html.replace('<!-- build 1.4 -->', '<!-- build 1.4 single-file -->')

out = site / 'mikdyad.html'
out.write_text(html, encoding='utf-8')
print('mikdyad.html:', round(out.stat().st_size / 1024), 'КБ')
