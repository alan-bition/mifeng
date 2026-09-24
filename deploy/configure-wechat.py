#!/usr/bin/env python3
"""Run directly in the server terminal; AppSecret input is never echoed."""
import getpass
import os
from pathlib import Path
import re

path = Path('/opt/mifeng/.env.production')
if os.geteuid() != 0:
    raise SystemExit('Please run with sudo.')
values = dict(line.split('=', 1) for line in path.read_text().splitlines()
              if '=' in line and not line.lstrip().startswith('#'))
secret = getpass.getpass('Paste WeChat AppSecret (input hidden): ').strip()
if not re.fullmatch(r'[A-Za-z0-9]{32}', secret):
    raise SystemExit('Invalid format; no configuration was changed.')
values['WECHAT_APP_SECRET'] = secret
values['WECHAT_APPID'] = 'wx9e907590e4524ffa'
values['WECHAT_SUBSCRIBE_TEMPLATE_ID'] = 'mE2WOgID2FuV8hIv2miVQ_XylznvNHW5JWIhsFcyRcQ'
values['WECHAT_MODE'] = 'production'
values['WECHAT_MINIPROGRAM_STATE'] = 'trial'
for key in ['DATABASE_URL', 'POSTGRES_PASSWORD', 'SESSION_SECRET']:
    value = values.get(key, '')
    if not value or any(s in value for s in ['replace-', 'paste-']):
        raise SystemExit(key + ' still needs configuration; no changes saved.')
if len(values['SESSION_SECRET']) < 32:
    raise SystemExit('SESSION_SECRET is too short; no changes saved.')
os.umask(0o077)
temp = path.with_suffix('.new')
with temp.open('x') as output:
    output.write(''.join(k + '=' + v + '\n' for k, v in values.items()))
os.chmod(temp, 0o600)
os.replace(temp, path)
print('WeChat configuration saved securely. No secret was printed.')
