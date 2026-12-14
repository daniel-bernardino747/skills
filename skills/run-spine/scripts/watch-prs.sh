#!/usr/bin/env bash
# Emite uma linha por PR novo, ou por mudança de estado, de base ou de head (push depois de rebase),
# nas branches de worktree do Orca (daniel-bernardino747/issue-<n>-<slug>).
#
# Uso (pela ferramenta Monitor):
#   bash watch-prs.sh [intervalo_em_segundos] [issues]
#   issues: alternância de regex com os números da leva atual, ex. "204|205|207".
#           Sem ela, vale qualquer branch issue-<n>-.
#
# O Monitor expira em ~30 min; rearme a cada expiração. O estado começa vazio de propósito:
# na primeira passada todo PR aberto sai como linha (os MERGED/CLOSED são só registrados),
# para não perder um PR que abriu no intervalo entre dois monitores.
# Roda com GH_REPO definido (o Repo do perfil da run-spine, ex.: dono/repo),
# ou de dentro do clone, que o gh usa para achar o repo.

interval="${1:-60}"
issues="${2:-[0-9]+}"
[ -n "$GH_REPO" ] && export GH_REPO
declare -A seen

while true; do
  snapshot=$(timeout 60 gh pr list --state all --limit 30 \
    --json number,headRefName,baseRefName,state,headRefOid,url \
    --jq ".[] | select(.headRefName | test(\"(^|/)issue-(${issues})-\")) | \"\(.number)\t\(.headRefName)\t\(.baseRefName)\t\(.state)\t\(.headRefOid[0:7])\t\(.url)\"" \
    </dev/null 2>/dev/null)

  while IFS=$'\t' read -r number head base state oid url; do
    [ -z "$number" ] && continue
    key="$base|$state|$oid"
    prev="${seen[$number]}"
    if [ -z "$prev" ]; then
      case "$state" in
        MERGED|CLOSED) ;;  # já resolvido: só registra
        *) echo "PR #$number $head base=$base state=$state head=$oid $url" ;;
      esac
    elif [ "$prev" != "$key" ]; then
      IFS='|' read -r pbase pstate poid <<< "$prev"
      echo "PR #$number $head mudou: base=$pbase state=$pstate head=$poid -> base=$base state=$state head=$oid $url"
    fi
    seen[$number]="$key"
  done <<< "$snapshot"

  sleep "$interval"
done
