#!/usr/bin/env bash
set -eu
# One disposable PID/network namespace per run. Only the trace directory is writable on the host.
bin=$(realpath "${BOMBADIL:-$(command -v bombadil)}")
node=$(node -p process.execPath)
test -x "$bin" && test -f web/dist/index.html || { printf 'Install Bombadil and run npm run build first.\n' >&2; exit 1; }
out=$(mktemp -d "${FUZZ_OUT:-${TMPDIR:-/tmp}}/etude-fuzz.XXXXXXXX")
printf 'Traces: %s\n' "$out"
if (($# == 0)); then set -- start decks study browse notes calendar stats settings types agents market; fi
status=0
for route in "$@"; do
  for width in ${FUZZ_WIDTHS:-1440 390}; do
    printf '\nRun: %s %s\n' "$route" "$width"
    bwrap --die-with-parent --unshare-all --new-session --clearenv \
      --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /bin /bin \
      --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/passwd /etc/passwd --ro-bind /etc/group /etc/group \
      --ro-bind /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt \
      --dev /dev --proc /proc --tmpfs /tmp --dir /tmp/profile \
      --ro-bind "$PWD" /app --ro-bind "$node" /tools/node --ro-bind "$bin" /tools/bombadil \
      --bind "$out" /out --chdir /app --setenv PATH /tools:/usr/bin --setenv HOME /tmp/profile \
      --setenv LANG C.UTF-8 --setenv CHROME "${CHROME:-/usr/bin/chromium}" \
      /tools/node test/fuzz/run.mjs "$route" "$width" "${FUZZ_SECONDS:-15}" || status=1
  done
done
exit "$status"
