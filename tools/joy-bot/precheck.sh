#!/bin/bash
# 봇 폴더에는 이 파일만 링크한다. 실제 저장소의 구현을 실행한다.
set -eu
script=$(/usr/bin/python3 -c 'import pathlib, sys; print(pathlib.Path(sys.argv[1]).resolve().with_name("blog_lock.py"))' "$0")
exec /usr/bin/python3 "$script" "$@"
